// Products that come in: from a supplier, or the first stock of a new pharmacy.
import { z } from "zod";
import { fail } from "@/lib/api";
import { can, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { isExpired } from "@/lib/batches";
import { dayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { MAX_MONEY } from "@/lib/limits";
import { roundTo } from "@/lib/money";
import { many } from "@/lib/plural";
import { getSettings } from "@/lib/settings";
import { fullName } from "@/modules/products/rules";
import { findOrMakeBatches, lockStock, moveStock, type Move, type Tx } from "./move";
import { batchNumber, dueDay, expiryDay, toDate, wholeNumber } from "./rules";
import { workBranch } from "./branch";
import { lockSupplier, newBillNo, settle, usableSupplier } from "@/modules/buying/debts";
import { bookOrder, openOrder } from "@/modules/buying/order-book";

export const DeliveryLineInput = z.object({
  productId: z.string(),
  /** The size of the unit that was counted: 100 = boxes of 100 pills. */
  unitSize: z.number().int().min(1),
  qty: wholeNumber("The number"),
  /** The buying price for ONE of this unit. null = the worker may not see buying prices. */
  cost: z
    .number({ message: "Please type the buying price as a number." })
    .min(0, "The buying price cannot be less than 0.")
    .max(MAX_MONEY, "The buying price is too big.")
    .nullable()
    .default(null),
  batchNo: batchNumber,
  expiry: expiryDay.default(null),
  /** The worker said: this medicine has no expiry date. */
  noExpiry: z.boolean().default(false),
});
export const DeliveryInput = z.object({
  branchId: z.string().nullish(),
  kind: z.enum(["BUY", "START"]).default("BUY"),
  supplierId: z.string().nullish(),
  orderId: z.string().nullish(),
  /** How many deliveries of the order were on the screen. With two workers, the same boxes came in the stock twice. */
  seen: z.number().int().optional(),
  billNo: z.string().trim().max(60, "The bill number is too long.").default(""),
  dueDate: dueDay.default(null),
  note: z.string().trim().max(500, "The note is too long (500 letters max).").default(""),
  lines: z.array(DeliveryLineInput).min(1, "Please add at least one product.").max(5000, "5,000 lines at most."),
});
type LineData = z.output<typeof DeliveryLineInput> & {
  /** The exact buying price of one smallest unit, when it does not fit in the 3 numbers of "cost" (Excel). */
  baseCost?: number;
};
export type DeliveryData = Omit<z.output<typeof DeliveryInput>, "lines"> & { lines: LineData[] };

/** The last buying price of one smallest unit, for each product. The own branch first. */
export async function lastCosts(tx: Tx | typeof db, productIds: string[], branchId: string) {
  const rows = await tx.$queryRaw<{ productId: string; cost: unknown }[]>`
    SELECT DISTINCT ON ("productId") "productId", cost FROM "Batch"
    WHERE "productId" = ANY(${productIds}) AND cost > 0
    ORDER BY "productId", ("branchId" = ${branchId}) DESC, "createdAt" DESC, id DESC`;
  return new Map(rows.map((r) => [r.productId, Number(r.cost)]));
}

export async function saveDelivery(user: CurrentUser, data: DeliveryData) {
  const branchId = await workBranch(user, data.branchId);
  const { pharmacy } = await getSettings();
  const today = dayKey(new Date(), user.timeZone);
  const seesCost = can(user, "costs.view");
  const ids = [...new Set(data.lines.map((l) => l.productId))];
  const products = new Map(
    (await db.product.findMany({ where: { id: { in: ids } }, include: { units: true } })).map((p) => [p.id, p]),
  );
  if (data.kind === "START" && (data.supplierId || data.orderId)) fail(400, "The first stock has no supplier.");
  const saved = await db.$transaction(
    async (tx) => {
      const order = data.orderId ? await openOrder(tx, data.orderId, branchId) : null;
      if (order && data.seen !== undefined && data.seen !== (await tx.delivery.count({ where: { orderId: order.id } })))
        fail(409, "Someone else received products of this order just now. Please open the page again.");
      const supplierId = order?.supplierId ?? (data.supplierId || null);
      if (supplierId) await usableSupplier(tx, supplierId, !order);
      if (supplierId) await lockSupplier(tx, supplierId);
      if (supplierId) await newBillNo(tx, supplierId, data.billNo);
      const last = await lastCosts(tx, ids, branchId);
      let priced = true;
      const lines = data.lines.map((l, i) => {
        const field = (name: string) => `lines.${i}.${name}`;
        const p = products.get(l.productId) ?? fail(400, "A product does not exist any more.", field("product"));
        const name = fullName(p);
        const unit =
          p.units.find((u) => u.size === l.unitSize) ??
          fail(409, `The units of "${name}" were changed. Please pick the product again.`, field("qty"));
        if (l.qty * unit.size > 1_000_000_000) fail(400, `The number of "${name}" is too big.`, field("qty"));
        if (!l.expiry && p.kind === "MEDICINE" && !l.noExpiry)
          fail(400, `Please type the expiry date of "${name}".`, field("expiry"));
        if (data.kind === "BUY" && isExpired(l.expiry, today))
          fail(400, `"${name}" is expired already. Please give it back to the supplier.`, field("expiry"));
        if (seesCost && l.cost === null)
          fail(400, `Please type the buying price of "${name}". Type 0 when it was free.`, field("cost"));
        // The worker may not see prices: take the price of the order, or else the last buying price.
        const ordered = order?.lines.find((o) => o.productId === p.id);
        const known = ordered ? Number(ordered.cost) / ordered.unitSize : (last.get(p.id) ?? 0);
        const cost = seesCost ? l.cost! : roundTo(known * unit.size, 3);
        if (!seesCost) priced = false;
        if (roundTo(cost, 3) !== cost) fail(400, `The buying price of "${name}" has too many numbers.`, field("cost"));
        const base = l.baseCost ?? roundTo(cost / l.unitSize, 6);
        const total = roundTo((l.baseCost === undefined ? cost : l.baseCost * l.unitSize) * l.qty, pharmacy.decimals);
        return { ...l, name, unitName: unit.name, cost, base, total };
      });
      const total = roundTo(
        lines.reduce((n, l) => n + l.total, 0),
        pharmacy.decimals,
      );
      await lockStock(tx, branchId, ids);
      const delivery = await tx.delivery.create({
        data: {
          branchId,
          kind: data.kind,
          supplierId,
          orderId: order?.id ?? null,
          billNo: data.billNo,
          dueDate: toDate(data.dueDate),
          note: data.note,
          total,
          priced,
          userId: user.id,
          userName: user.name,
        },
      });
      const moves: Move[] = [];
      const rows = [];
      const batches = await findOrMakeBatches(
        tx,
        branchId,
        lines.map((l) => ({
          productId: l.productId,
          batchNo: l.batchNo,
          expiry: l.expiry,
          cost: l.base,
          supplierId,
        })),
      );
      for (const [i, l] of lines.entries()) {
        const batch = batches[i];
        moves.push({ batchId: batch.id, productId: l.productId, qty: l.qty * l.unitSize, cost: l.base });
        rows.push({
          deliveryId: delivery.id,
          productId: l.productId,
          batchId: batch.id,
          batchNo: l.batchNo,
          expiry: toDate(l.expiry),
          unitName: l.unitName,
          unitSize: l.unitSize,
          qty: l.qty,
          cost: l.cost,
          total: l.total,
        });
      }
      await tx.deliveryLine.createMany({ data: rows });
      await moveStock(
        tx,
        {
          branchId,
          user,
          kind: data.kind === "START" ? "START" : "RECEIVE",
          refId: delivery.id,
          reason: data.billNo ? `Bill ${data.billNo}` : "",
        },
        moves,
      );
      if (order)
        await bookOrder(
          tx,
          order.id,
          moves.map((m) => ({ productId: m.productId, qty: m.qty })),
        );
      if (supplierId) await settle(tx, supplierId);
      return delivery;
    },
    { timeout: 120_000, maxWait: 15_000 },
  );
  await logActivity({
    user,
    action: "delivery.create",
    entity: "delivery",
    entityId: saved.id,
    branchId,
    summary: `${data.kind === "START" ? "First stock" : "Delivery"} ${saved.number}: ${many(data.lines.length, "line")}`,
    after: {
      lines: data.lines.slice(0, 200).map((l) => {
        const p = products.get(l.productId)!;
        return `${l.qty} ${p.units.find((u) => u.size === l.unitSize)?.name} ${fullName(p)}`;
      }),
      billNo: data.billNo,
    },
  });
  return saved;
}
