// Suppliers, orders, bills, payments, and products that go back to the supplier.
// Locks are always taken in this order: order, supplier, stock.
import type { z } from "zod";
import { useBox } from "@/modules/sales/cash";
import { countAgain } from "@/modules/sales/shifts";
import { fail } from "@/lib/api";
import { can, canSeeBranch, type CurrentUser } from "@/lib/auth";
import { diff, logActivity } from "@/lib/activity";
import { dayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatMoney, roundTo } from "@/lib/money";
import { many } from "@/lib/plural";
import { getSettings, moneyOf } from "@/lib/settings";
import { sameText } from "@/lib/same-text";
import { fullName } from "@/modules/products/rules";
import { workBranch } from "@/modules/stock/branch";
import { lastCosts } from "@/modules/stock/deliveries";
import { lockStock, moveStock, type Tx } from "@/modules/stock/move";
import { dayOf, toDate } from "@/modules/stock/rules";
import { lockFollowers, newPriceFollows, type NewPrice } from "@/modules/stock/transfers";
import { debtsOf, lockSupplier, newBillNo, settle, usableSupplier } from "./debts";
import { openOrder } from "./order-book";
import {
  PAY_KINDS,
  type BillInput,
  type OldBillInput,
  type OrderInput,
  type PaymentInput,
  type SupplierChange,
  type SupplierReturnInput,
} from "./rules";

const GONE = "Not found. It may have been removed. Please open the list again.";
const money = async (n: number) => formatMoney(n, moneyOf(await getSettings()));

// ---------- Suppliers ----------

export async function saveSupplier(
  user: CurrentUser,
  data: z.output<typeof SupplierChange> & { name: string },
  id?: string,
) {
  const same = await db.supplier.findFirst({
    where: { name: sameText(data.name), ...(id ? { id: { not: id } } : {}) },
  });
  if (same) fail(409, `There is a supplier with the name ${same.name} already.`, "name");
  const before = id ? await db.supplier.findUniqueOrThrow({ where: { id } }) : null;
  const s = id ? await db.supplier.update({ where: { id }, data }) : await db.supplier.create({ data });
  const d = before ? diff(before, data) : null;
  if (!d || d.changed)
    await logActivity({
      user,
      action: before ? "supplier.update" : "supplier.create",
      entity: "supplier",
      entityId: s.id,
      summary: before ? `Changed supplier ${s.name}` : `Added supplier ${s.name}`,
      before: d?.before,
      after: d?.after,
    });
  return s;
}

export async function changeSupplier(user: CurrentUser, id: string, data: z.output<typeof SupplierChange>) {
  const s = await db.supplier.findUniqueOrThrow({ where: { id } });
  return saveSupplier(user, { name: s.name, ...data }, id);
}

export async function switchSupplier(user: CurrentUser, id: string, active: boolean) {
  const s = await db.supplier.update({ where: { id }, data: { active } });
  await logActivity({
    user,
    action: active ? "supplier.on" : "supplier.off",
    entity: "supplier",
    entityId: id,
    summary: `Turned ${active ? "on" : "off"} supplier ${s.name}`,
  });
  return s;
}

// ---------- Orders ----------

export async function readOrder(user: CurrentUser, id: string) {
  const o = await db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: true, supplier: true } });
  if (!canSeeBranch(user, o.branchId)) fail(404, GONE);
  return o;
}

async function orderLines(tx: Tx, user: CurrentUser, branchId: string, lines: z.output<typeof OrderInput>["lines"]) {
  const ids = [...new Set(lines.map((l) => l.productId))];
  const products = new Map(
    (await tx.product.findMany({ where: { id: { in: ids } }, include: { units: true } })).map((p) => [p.id, p]),
  );
  const last = await lastCosts(tx, ids, branchId);
  const seesCost = can(user, "costs.view");
  const seen = new Set<string>();
  return lines.map((l, i) => {
    const field = (name: string) => `lines.${i}.${name}`;
    const p = products.get(l.productId) ?? fail(400, "A product does not exist any more.", field("product"));
    const name = fullName(p);
    const unit =
      p.units.find((u) => u.size === l.unitSize) ??
      fail(409, `The units of "${name}" were changed. Please pick the product again.`, field("qty"));
    if (l.qty * unit.size > 1_000_000_000) fail(400, `The number of "${name}" is too big.`, field("qty"));
    if (seen.has(`${p.id}|${unit.size}`)) fail(400, `"${name}" is in the list two times.`, field("product"));
    seen.add(`${p.id}|${unit.size}`);
    const cost = seesCost && l.cost !== null ? l.cost : roundTo((last.get(p.id) ?? 0) * unit.size, 3);
    if (roundTo(cost, 3) !== cost) fail(400, `The buying price of "${name}" has too many numbers.`, field("cost"));
    return { productId: p.id, unitName: unit.name, unitSize: unit.size, qty: l.qty, cost };
  });
}

/** A new order, or a change of an order when nothing of it came yet. */
export async function saveOrder(user: CurrentUser, data: z.output<typeof OrderInput>, id?: string) {
  if (id) await readOrder(user, id);
  const branchId = await workBranch(user, data.branchId);
  const order = await db.$transaction(
    async (tx) => {
      if (id && (await openOrder(tx, id, null)).status !== "ORDERED")
        fail(409, "A part of this order is here already. You cannot change it any more.");
      if (id && data.seen && !(await tx.purchaseOrderLine.count({ where: { id: data.seen, orderId: id } })))
        fail(409, "Someone else changed this order a moment ago. Please open the page again.");
      const supplier = await usableSupplier(tx, data.supplierId);
      const lines = await orderLines(tx, user, branchId, data.lines);
      const values = { supplierId: supplier.id, branchId, note: data.note };
      if (!id)
        return tx.purchaseOrder.create({
          data: { ...values, userId: user.id, userName: user.name, lines: { create: lines } },
          include: { supplier: true },
        });
      await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
      return tx.purchaseOrder.update({
        where: { id },
        data: { ...values, lines: { create: lines } },
        include: { supplier: true },
      });
    },
    { timeout: 30_000 },
  );
  await logActivity({
    user,
    action: id ? "order.update" : "order.create",
    entity: "order",
    entityId: order.id,
    branchId,
    summary: `${id ? "Changed order" : "Order"} ${order.number} ${id ? "for" : "to"} ${order.supplier.name}: ${many(data.lines.length, "line")}`,
  });
  return order;
}

/** Nothing came: the order is stopped. A part came: the rest does not come any more. */
export async function stopOrder(user: CurrentUser, id: string, reason: string) {
  const o = await readOrder(user, id);
  await db.$transaction(async (tx) => {
    const now = await openOrder(tx, id, null);
    await tx.purchaseOrder.update({
      where: { id },
      data: { status: now.status === "PART" ? "CLOSED" : "CANCELLED" },
    });
  });
  await logActivity({
    user,
    action: "order.stop",
    entity: "order",
    entityId: id,
    branchId: o.branchId,
    summary: `Stopped order ${o.number} to ${o.supplier.name}: ${reason}`,
  });
}

// ---------- Bills and payments ----------

/** A bill from before this system: only the money. */
export async function addOldBill(user: CurrentUser, supplierId: string, data: z.output<typeof OldBillInput>) {
  const branchId = await workBranch(user, data.branchId);
  const { pharmacy } = await getSettings();
  if (roundTo(data.total, pharmacy.decimals) !== data.total)
    fail(400, "This has too many numbers after the dot.", "total");
  const { bill, supplier } = await db.$transaction(async (tx) => {
    const supplier = await usableSupplier(tx, supplierId, false);
    await lockSupplier(tx, supplierId);
    await newBillNo(tx, supplierId, data.billNo);
    const bill = await tx.delivery.create({
      data: {
        kind: "OLD",
        branchId,
        supplierId,
        billNo: data.billNo,
        total: data.total,
        dueDate: toDate(data.dueDate),
        note: data.note,
        userId: user.id,
        userName: user.name,
      },
    });
    await settle(tx, supplierId);
    return { bill, supplier };
  });
  await logActivity({
    user,
    action: "bill.old",
    entity: "supplier",
    entityId: supplierId,
    branchId,
    summary: `Old bill ${data.billNo || bill.number} of ${supplier.name}: ${await money(data.total)}`,
  });
  return bill;
}

export async function paySupplier(user: CurrentUser, supplierId: string, data: z.output<typeof PaymentInput>) {
  const s = await getSettings();
  if (roundTo(data.amount, s.pharmacy.decimals) !== data.amount)
    fail(400, "This has too many numbers after the dot.", "amount");
  let name: string = PAY_KINDS.CASH;
  if (data.kind !== "CASH") {
    const place = s.payments[data.kind === "BANK" ? "bank" : "mobile"].find((p) => p.id === data.placeId && p.on);
    if (!place)
      return fail(400, `Please pick the ${data.kind === "BANK" ? "bank" : "mobile money service"}.`, "placeId");
    name = place.name;
    if (!data.number) fail(400, "Please type the payment number.", "number");
  }
  const { payment, supplier } = await db.$transaction(async (tx) => {
    const supplier = await usableSupplier(tx, supplierId, false);
    await lockSupplier(tx, supplierId);
    const bill = data.deliveryId
      ? await tx.delivery.findFirst({ where: { id: data.deliveryId, supplierId, kind: { in: ["BUY", "OLD"] } } })
      : null;
    if (data.deliveryId && (!bill || !canSeeBranch(user, bill.branchId))) fail(404, "This bill does not exist.");
    if (!bill && !user.allBranches) fail(400, "Please pick a bill of your branch.", "deliveryId");
    if (data.kind !== "CASH") {
      const same = await tx.supplierPayment.findFirst({
        where: { supplierId, placeId: data.placeId, number: data.number, removedAt: null },
      });
      if (same) fail(409, `Payment number ${data.number} is saved already.`, "number");
    }
    const debt = bill
      ? roundTo(Number(bill.total) - Number(bill.paid), 3)
      : Math.max(0, (await debtsOf(tx, dayKey(new Date(), user.timeZone), { supplierId })).get(supplierId)?.debt ?? 0);
    if (data.amount > debt && !data.more)
      fail(400, `This is more than we owe (${formatMoney(debt, moneyOf(s))}).`, "amount");
    const box = data.kind === "CASH" && data.shiftId ? await useBox(tx, user, data.shiftId) : null;
    const payment = await tx.supplierPayment.create({
      data: {
        shiftId: box?.id,
        supplierId,
        deliveryId: bill?.id ?? null,
        branchId: bill?.branchId ?? user.branchId,
        amount: data.amount,
        kind: data.kind,
        placeId: data.kind === "CASH" ? "" : data.placeId,
        name,
        number: data.kind === "CASH" ? "" : data.number,
        note: data.note,
        userId: user.id,
        userName: user.name,
      },
    });
    await settle(tx, supplierId);
    return { payment, supplier };
  });
  await logActivity({
    user,
    action: "supplier.pay",
    entity: "supplier",
    entityId: supplierId,
    branchId: payment.branchId,
    summary: `Paid ${await money(data.amount)} to ${supplier.name} (${name}${data.number && data.kind !== "CASH" ? ` ${data.number}` : ""})`,
  });
  return payment;
}

/** A payment that was typed wrong. It stays in the list, with who took it back and why. */
export async function removePayment(user: CurrentUser, id: string, why: string) {
  const p = await db.supplierPayment.findUniqueOrThrow({ where: { id }, include: { supplier: true } });
  if (!user.allBranches && p.branchId !== user.branchId) fail(404, GONE);
  await db.$transaction(async (tx) => {
    await lockSupplier(tx, p.supplierId);
    const done = await tx.supplierPayment.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: new Date(), removedBy: user.name, removedWhy: why },
    });
    if (!done.count) fail(409, "Someone took this payment back already.");
    await settle(tx, p.supplierId);
    if (p.shiftId) {
      await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${p.shiftId} FOR UPDATE`;
      await countAgain(tx, p.shiftId);
    }
  });
  await logActivity({
    user,
    action: "supplier.pay_remove",
    entity: "supplier",
    entityId: p.supplierId,
    branchId: p.branchId,
    summary: `Took back a payment of ${await money(Number(p.amount))} to ${p.supplier.name}: ${why}`,
  });
}

/** Corrects the bill of a delivery. New buying prices also go to the products that are still in stock. */
export async function correctBill(user: CurrentUser, id: string, sent: z.output<typeof BillInput>) {
  const seen = await db.delivery.findUniqueOrThrow({ where: { id } });
  if (!canSeeBranch(user, seen.branchId)) fail(404, GONE);
  if (seen.kind === "OLD" && sent.lines.length) fail(400, "This bill has no products.");
  if (seen.kind === "START" && sent.supplierId) fail(400, "The first stock has no supplier.", "supplierId");
  const { pharmacy } = await getSettings();
  const changes = await db.$transaction(
    async (tx) => {
      // Two suppliers: always in the same order.
      const suppliers = [...new Set([seen.supplierId, sent.supplierId].filter((x): x is string => !!x))].sort();
      for (const s of suppliers) await lockSupplier(tx, s);
      const d = await tx.delivery.findUniqueOrThrow({
        where: { id },
        include: { lines: true, supplier: true, payments: { where: { removedAt: null } }, returns: true },
      });
      if (d.supplierId !== seen.supplierId) fail(409, "Someone else changed this bill just now. Please open it again.");
      const data = {
        supplierId: sent.supplierId === undefined ? d.supplierId : sent.supplierId,
        billNo: sent.billNo ?? d.billNo,
        dueDate: sent.dueDate === undefined ? dayOf(d.dueDate) : sent.dueDate,
        lines: sent.lines,
      };
      const next = data.supplierId ? await usableSupplier(tx, data.supplierId, data.supplierId !== d.supplierId) : null;
      if (d.supplierId !== data.supplierId) {
        if (d.kind === "OLD" && !next) fail(400, "Please pick a supplier.", "supplierId");
        if (d.orderId) fail(400, "This delivery belongs to an order, so the supplier cannot change.", "supplierId");
        if (d.payments.length || d.returns.length)
          fail(400, "This bill has a payment or a return already, so the supplier cannot change.", "supplierId");
      }
      if (data.supplierId) await newBillNo(tx, data.supplierId, data.billNo, id);
      const lines = data.lines.flatMap((x) => {
        const l = d.lines.find((y) => y.id === x.id) ?? fail(404, "A line does not exist. Please open the page again.");
        if (roundTo(x.cost, 3) !== x.cost) fail(400, "A buying price has too many numbers after the dot.");
        return Number(l.cost) === x.cost ? [] : [{ ...l, now: x.cost }];
      });
      const otherSupplier = d.supplierId !== data.supplierId;
      const touched = otherSupplier ? d.lines : lines;
      await lockStock(
        tx,
        d.branchId,
        touched.map((l) => l.productId),
      );
      await lockFollowers(tx, [...new Set(touched.map((l) => l.batchId))]);
      for (const l of lines)
        await tx.deliveryLine.update({
          where: { id: l.id },
          data: { cost: l.now, total: roundTo(l.now * l.qty, pharmacy.decimals) },
        });
      // One batch can come from more than one delivery: then its price is the middle of them.
      const changed = new Map<string, NewPrice>();
      for (const batchId of new Set(lines.map((l) => l.batchId))) {
        const all = await tx.deliveryLine.findMany({ where: { batchId } });
        const pieces = all.reduce((n, l) => n + l.qty * l.unitSize, 0);
        const cost = roundTo(all.reduce((n, l) => n + Number(l.cost) * l.qty, 0) / pieces, 6);
        const old = await tx.batch.findUniqueOrThrow({ where: { id: batchId }, select: { cost: true } });
        await tx.batch.update({ where: { id: batchId }, data: { cost } });
        changed.set(batchId, { batchId, more: cost - Number(old.cost) });
      }
      if (otherSupplier) {
        await tx.batch.updateMany({
          where: { id: { in: d.lines.map((l) => l.batchId) } },
          data: { supplierId: data.supplierId },
        });
        for (const { batchId } of d.lines) if (!changed.has(batchId)) changed.set(batchId, { batchId, more: 0 });
      }
      await newPriceFollows(
        tx,
        [...changed.values()],
        otherSupplier ? { old: d.supplierId, now: data.supplierId } : undefined,
      );
      const total =
        d.kind === "OLD"
          ? Number(d.total)
          : roundTo(
              (await tx.deliveryLine.findMany({ where: { deliveryId: id } })).reduce((n, l) => n + Number(l.total), 0),
              pharmacy.decimals,
            );
      await tx.delivery.update({
        where: { id },
        data: {
          supplierId: data.supplierId,
          billNo: data.billNo,
          dueDate: toDate(data.dueDate),
          total,
          priced: true,
          ...(data.supplierId ? {} : { paid: 0 }),
        },
      });
      for (const s of suppliers) await settle(tx, s);
      return diff(
        { supplier: d.supplier?.name ?? "", billNo: d.billNo, dueDate: dayOf(d.dueDate), total: Number(d.total) },
        { supplier: next?.name ?? "", billNo: data.billNo, dueDate: data.dueDate, total },
      );
    },
    { timeout: 60_000 },
  );
  if (changes.changed || !seen.priced)
    await logActivity({
      user,
      action: "bill.correct",
      entity: "delivery",
      entityId: id,
      branchId: seen.branchId,
      summary: changes.changed ? `Corrected delivery ${seen.number}` : `Checked the prices of delivery ${seen.number}`,
      before: changes.before,
      after: changes.after,
    });
}

// ---------- Back to the supplier ----------

export async function returnToSupplier(user: CurrentUser, data: z.output<typeof SupplierReturnInput>) {
  const branchId = await workBranch(user, data.branchId);
  const { pharmacy } = await getSettings();
  if (data.reason === "Other" && data.note.length < 3) fail(400, "Please write what happened.", "note");
  if (data.total !== null && roundTo(data.total, pharmacy.decimals) !== data.total)
    fail(400, "This has too many numbers after the dot.", "total");
  const ids = data.items.map((i) => i.batchId);
  if (new Set(ids).size < ids.length) fail(400, "The same batch is in the list two times.");
  const reason = data.note ? `${data.reason}: ${data.note}` : data.reason;
  const { row, supplier } = await db.$transaction(
    async (tx) => {
      const supplier = await usableSupplier(tx, data.supplierId, false);
      await lockSupplier(tx, supplier.id);
      if (data.deliveryId) {
        const d = await tx.delivery.findUnique({ where: { id: data.deliveryId } });
        if (!d || d.supplierId !== supplier.id || d.branchId !== branchId) fail(404, "This delivery does not exist.");
      }
      const found = await tx.batch.findMany({ where: { id: { in: ids }, branchId }, include: { product: true } });
      if (found.length < ids.length) fail(404, "A batch does not exist in this branch. Please open the page again.");
      await lockStock(
        tx,
        branchId,
        found.map((b) => b.productId),
      );
      const batches = new Map(found.map((b) => [b.id, b]));
      const lines = data.items.map((i) => {
        const b = batches.get(i.batchId)!;
        return {
          productId: b.productId,
          batchId: b.id,
          name: fullName(b.product),
          batchNo: b.batchNo,
          qty: i.qty,
          cost: Number(b.cost),
        };
      });
      const sum = roundTo(
        lines.reduce((n, l) => n + l.qty * l.cost, 0),
        pharmacy.decimals,
      );
      const row = await tx.supplierReturn.create({
        data: {
          supplierId: supplier.id,
          deliveryId: data.deliveryId || null,
          branchId,
          total: can(user, "costs.view") ? (data.total ?? sum) : sum,
          reason,
          lines,
          userId: user.id,
          userName: user.name,
        },
      });
      await moveStock(
        tx,
        { branchId, user, kind: "SUPPLIER", refId: row.id, reason: `${supplier.name}. ${reason}` },
        lines.map((l) => ({ batchId: l.batchId, productId: l.productId, qty: -l.qty, cost: l.cost })),
      );
      await settle(tx, supplier.id);
      return { row, supplier };
    },
    { timeout: 60_000 },
  );
  await logActivity({
    user,
    action: "supplier.return",
    entity: "supplier",
    entityId: supplier.id,
    branchId,
    summary: `Gave ${many(data.items.length, "line")} back to ${supplier.name} (${reason})`,
  });
  return row;
}
