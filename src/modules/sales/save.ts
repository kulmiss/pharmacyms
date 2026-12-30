// Saves a sale. "Live" sales (the customer still waits) are refused when something is wrong. Sales that were made
// without internet already happened: they are always kept, and "problem" tells a manager what to look at.
import { createHash } from "crypto";
import type { Batch, Register, Sale } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, type CurrentUser } from "@/lib/auth";
import { addAlert } from "@/lib/alerts";
import { tellOwner } from "@/modules/outside-alerts/tell";
import { logActivity } from "@/lib/activity";
import { isExpired, takeFrom } from "@/lib/batches";
import { dayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { getFeatures } from "@/lib/features";
import { formatMoney, roundTo } from "@/lib/money";
import { inLimit, saleMoney } from "@/lib/sale";
import { getSettings, moneyOf } from "@/lib/settings";
import { taxPercentFor } from "@/lib/tax";
import { formatStock } from "@/lib/units";
import { fullName } from "@/modules/products/rules";
import { lastCosts } from "@/modules/stock/deliveries";
import { findOrMakeBatch, lockStock, moveStock, type Move, type Tx } from "@/modules/stock/move";
import { dayOf } from "@/modules/stock/rules";
import type { SaleData } from "./rules";
import { isApproval, isSealedStart, isSealedYes } from "./approvals";
import { countAgain, saneTime } from "./shifts";

/** The same sale sent again is the same sale, also when it was marked "offline" in between. */
const fingerprint = ({ offline: _, worker, ...rest }: SaleData) =>
  createHash("sha256")
    .update(JSON.stringify({ ...rest, worker: worker.id }))
    .digest("hex");

const TAX_CHANGED = "The tax changed. Please check the sale again.";
export type SavedSale = { sale: Sale; productIds: string[]; again: boolean };

export async function saveSale(reg: Register, worker: CurrentUser, data: SaleData): Promise<SavedSale> {
  const live = !data.offline;
  const problems: string[] = [];
  /** A live sale stops here. A sale that already happened goes on, and a manager reads this. */
  const wrong = (status: number, message: string, note = message) => {
    if (live) fail(status, message);
    problems.push(note);
  };
  const bodyHash = fingerprint(data);
  const productIds = [...new Set(data.lines.map((l) => l.productId))];
  const old = await db.sale.findUnique({ where: { id: data.id } });
  if (old) return sameSale(old, bodyHash, productIds);

  const [s, features, branch] = await Promise.all([
    getSettings(),
    getFeatures(),
    db.branch.findUniqueOrThrow({ where: { id: reg.branchId }, select: { active: true, name: true } }),
  ]);
  const { decimals } = s.pharmacy;
  const money = moneyOf(s);
  if (!can(worker, "sales.sell")) wrong(403, "You are not allowed to sell.", `${worker.name} is not allowed to sell.`);
  if (data.worker.sealed && !(await isSealedStart(worker, data.worker.sealed, data.id)))
    wrong(
      403,
      "Your PIN was wrong. Please log in again.",
      `The page was opened without internet in the name of ${worker.name}, but with a wrong PIN. Who sold this?`,
    );
  if (!worker.allBranches && worker.branchId !== reg.branchId)
    wrong(403, "This computer belongs to another branch.", `${worker.name} works in another branch.`);
  if (!reg.active) wrong(403, "This computer is turned off for selling. Please ask your manager.");
  if (!branch.active) wrong(403, `The branch ${branch.name} is turned off. Nobody can sell here.`);

  const products = new Map(
    (await db.product.findMany({ where: { id: { in: productIds } }, include: { units: true } })).map((p) => [p.id, p]),
  );
  for (const l of data.lines) {
    const p = products.get(l.productId);
    if (!p) return fail(400, `"${l.name}" does not exist.`); // products are never deleted: this is not a real sale
    const name = fullName(p);
    const unit = p.units.find((u) => u.size === l.unitSize);
    if (l.qty * l.unitSize > 1_000_000_000) fail(400, `The number of "${name}" is too big.`);
    if (!p.active) wrong(409, `"${name}" is turned off. Nobody can sell it.`);
    if (!unit || !unit.sell) wrong(409, `"${name}" is not sold as ${l.unitName} any more.`);
    else if (live && Number(unit.price) !== l.price)
      fail(409, `The price of "${name}" changed to ${formatMoney(unit.price, money)}. Please check the sale again.`);
    else if (Number(unit.price) !== l.price && (await priceAt(p.id, unit.name, data.at)) !== l.price)
      problems.push(
        `${name}: sold for ${formatMoney(l.price, money)}, the price is ${formatMoney(unit.price, money)}.`,
      );
    if (!l.price) wrong(409, `"${name}" has no price yet.`);
    const tax = taxPercentFor(s.tax, p.taxPercent === null ? null : Number(p.taxPercent));
    if (l.taxPercent !== tax) wrong(409, TAX_CHANGED, `${name}: sold with ${l.taxPercent}% tax, the tax is ${tax}%.`);
  }
  if (s.tax.on && data.tax.inside !== s.tax.inside)
    wrong(
      409,
      TAX_CHANGED,
      `The tax was counted ${data.tax.inside ? "inside" : "on top of"} the prices. That is not right now.`,
    );

  const sum = saleMoney(data.lines, data.discount, data.tax.inside, decimals);
  if (sum.total !== data.total) wrong(409, "The total is not right. Please check the sale again.");
  let approved: { id: string; name: string } | null = null;
  if (sum.discount > 0) {
    if (!features.discounts) wrong(403, "Discounts are turned off.");
    else if (data.approval && !inLimit(sum.subtotal, sum.discount, worker.maxDiscount, decimals)) {
      approved = await db.user.findUnique({ where: { id: data.approval.id }, select: { id: true, name: true } });
      const yes =
        approved &&
        (isApproval(data.approval, data.id, sum.subtotal, sum.discount) ||
          (!live && (await isSealedYes(reg, worker, data.approval, data.id, sum.subtotal, sum.discount))));
      if (!yes)
        wrong(
          403,
          "The yes of the manager is not for this sale any more. Please ask again.",
          `Discount of ${formatMoney(sum.discount, money)}. ${approved?.name ?? "A manager"} should have said yes, but the PIN was wrong. Please check it.`,
        );
    } else if (!inLimit(sum.subtotal, sum.discount, worker.maxDiscount, decimals))
      wrong(
        403,
        worker.maxDiscount
          ? `You can give ${worker.maxDiscount}% discount at most. Ask a manager for more.`
          : "You cannot give a discount. Ask a manager.",
        `Discount of ${formatMoney(sum.discount, money)} is more than ${worker.name} may give.`,
      );
  }
  const payments = checkPayments(data, sum.total, decimals, s.payments, wrong);

  const today = dayKey(saneTime(data.at), s.pharmacy.timeZone);
  const result = await db.$transaction(
    async (tx) => {
      await lockStock(tx, reg.branchId, productIds);
      // The same sale can arrive two times at the same moment. The second one waits at the lock and sees it here.
      const twice = await tx.sale.findUnique({ where: { id: data.id } });
      if (twice) return { sale: twice, again: true };
      const shift = await shiftFor(tx, reg, worker, data, live, problems);
      const batches = await tx.batch.findMany({
        where: { branchId: reg.branchId, productId: { in: productIds } },
      });
      const moves: Move[] = [];
      const lines = [];
      for (const [i, l] of data.lines.entries()) {
        const p = products.get(l.productId)!;
        const name = fullName(p);
        const need = l.qty * l.unitSize;
        const mine = batches
          .filter((b) => b.productId === p.id)
          .map((b) => ({ id: b.id, expiry: dayOf(b.expiry), qty: b.qty, row: b }));
        const { parts, missing } = takeFrom(mine, need, today, l.batchId);
        const taken: { row: Batch; qty: number }[] = parts.map((x) => ({ row: x.batch.row, qty: x.qty }));
        if (missing > 0) {
          const units = p.units.map((u) => ({ name: u.name, size: u.size }));
          wrong(
            409,
            `There is not enough "${name}". In stock: ${formatStock(need - missing, units)}. Someone may have sold it a moment ago.`,
            `${name}: sold ${formatStock(missing, units)} more than there was. Please count it.`,
          );
          const row = await shortBatch(
            tx,
            reg.branchId,
            p.id,
            mine.map((b) => b.row),
          );
          taken.push({ row, qty: missing });
        }
        const expired = taken.some((t) => isExpired(dayOf(t.row.expiry), today));
        if (expired) {
          if (s.blockExpired) wrong(409, `"${name}" is expired. It cannot be sold.`);
          else if (!l.expiredOk) wrong(409, `"${name}" is expired. Please look at the red warning first.`);
        }
        // The next line of the same product sees what this line took.
        for (const t of taken) {
          t.row.qty -= t.qty;
          moves.push({ batchId: t.row.id, productId: p.id, qty: -t.qty, cost: t.row.cost });
        }
        lines.push({
          pos: i,
          productId: p.id,
          name,
          unitName: l.unitName,
          unitSize: l.unitSize,
          qty: l.qty,
          baseQty: need,
          price: l.price,
          taxPercent: l.taxPercent,
          ...sum.lines[i],
          cost: roundTo(
            taken.reduce((n, t) => n + t.qty * Number(t.row.cost), 0),
            6,
          ),
          expired,
          batches: {
            create: taken.map((t) => ({
              batchId: t.row.id,
              qty: t.qty,
              cost: t.row.cost,
              expiry: t.row.expiry,
              batchNo: t.row.batchNo,
            })),
          },
        });
      }
      if (data.offline) problems.push(...(await countedAfter(tx, reg.branchId, data, products)));
      const number = await freeNumber(tx, data.number, live, problems);
      const sale = await tx.sale.create({
        data: {
          id: data.id,
          number,
          branchId: reg.branchId,
          registerId: reg.id,
          shiftId: shift.id,
          userId: worker.id,
          userName: worker.name,
          at: saneTime(data.at),
          offline: data.offline,
          subtotal: sum.subtotal,
          discount: sum.discount,
          discountWhy: data.discountWhy,
          approvedId: approved?.id,
          approvedName: approved?.name,
          taxName: data.tax.name,
          taxInside: data.tax.inside,
          tax: sum.tax,
          total: sum.total,
          cost: roundTo(
            lines.reduce((n, l) => n + l.cost, 0),
            6,
          ),
          currency: s.pharmacy.currency,
          problem: problems.join("\n"),
          bodyHash,
          lines: { create: lines },
          payments: { create: payments },
        },
      });
      await moveStock(
        tx,
        { branchId: reg.branchId, user: worker, kind: "SALE", refId: sale.id, reason: number, below: data.offline },
        moves,
      );
      const n = Number(data.number.split("-")[1]);
      await tx.register.updateMany({ where: { id: reg.id, lastNumber: { lt: n } }, data: { lastNumber: n } });
      await tx.register.update({ where: { id: reg.id }, data: { lastSeenAt: new Date() } });
      if (shift.closedAt) await countAgain(tx, shift.id);
      return { sale, again: false };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
  if (result.again) return sameSale(result.sale, bodyHash, productIds);
  await tellActivity(reg, worker, result.sale, data, products);
  return { ...result, productIds };
}

function sameSale(sale: Sale, bodyHash: string, productIds: string[]): SavedSale {
  if (sale.bodyHash !== bodyHash) fail(409, "Another sale with this number is saved already.");
  return { sale, productIds, again: true };
}

/** The price at that moment, when it changed after the sale. null = it did not change since. */
async function priceAt(productId: string, unitName: string, at: string) {
  const next = await db.priceChange.findFirst({
    where: { productId, unitName, at: { gt: new Date(at) } },
    orderBy: { at: "asc" },
  });
  return next?.oldPrice ? Number(next.oldPrice) : null;
}

type Wrong = (status: number, message: string, note?: string) => void;
type Places = {
  mobile: { id: string; name: string; on: boolean }[];
  bank: { id: string; name: string; on: boolean }[];
};
function checkPayments(data: SaleData, total: number, decimals: number, places: Places, wrong: Wrong) {
  const list = data.payments.filter((p) => p.amount > 0);
  const sum = roundTo(
    list.reduce((n, p) => n + p.amount, 0),
    decimals,
  );
  if (sum !== total) wrong(400, "The payments together are not the same as the total.");
  return list.map((p) => {
    if (roundTo(p.amount, decimals) !== p.amount) wrong(400, "A payment has too many numbers after the dot.");
    if (p.kind === "CASH") return { kind: p.kind, name: "Cash", amount: p.amount, given: Math.max(p.given, p.amount) };
    const place = places[p.kind === "BANK" ? "bank" : "mobile"].find((x) => x.id === p.placeId);
    if (!place || !place.on)
      wrong(400, "Please pick the mobile money service or the bank.", `The payment "${p.name}" is not in Settings.`);
    if (!p.number) wrong(400, "Please type the payment number.", `The payment with ${p.name} has no payment number.`);
    return { kind: p.kind, placeId: p.placeId, name: place?.name ?? p.name, amount: p.amount, number: p.number };
  });
}

/** The shift of the sale. A sale from before without its shift (it never came) gets one, so it is not lost. */
async function shiftFor(tx: Tx, reg: Register, worker: CurrentUser, data: SaleData, live: boolean, problems: string[]) {
  // Nobody closes the shift while we save: else its cash is counted without this sale. And one sale at a time:
  // two late sales of a closed shift both count its cash again, and with a shared lock each waited for the other.
  await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${data.shiftId} FOR UPDATE`;
  const shift = await tx.shift.findUnique({ where: { id: data.shiftId } });
  if (shift && shift.registerId === reg.id) {
    if (shift.closedAt && live) fail(409, "This shift is closed. Please open a new one.");
    return shift;
  }
  if (live || shift) return fail(409, "This shift is not open. Please open a shift first.");
  problems.push("The start of the shift is not known. The cash at the start is saved as 0.");
  return tx.shift.create({
    data: {
      id: data.shiftId,
      branchId: reg.branchId,
      registerId: reg.id,
      userId: worker.id,
      userName: worker.name,
      openedAt: saneTime(data.at),
      openCash: 0,
    },
  });
}

/** More was sold than there was: the newest batch goes below 0, so the history stays right. */
async function shortBatch(tx: Tx, branchId: string, productId: string, batches: Batch[]) {
  const newest = [...batches].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (newest) return newest;
  const cost = (await lastCosts(tx, [productId], branchId)).get(productId) ?? 0;
  return findOrMakeBatch(tx, { branchId, productId, batchNo: "", expiry: null, cost });
}

/** The shelf was counted after this sale, but before the sale arrived: then the count took it off already. */
async function countedAfter(
  tx: Tx,
  branchId: string,
  data: SaleData,
  products: Map<string, { name: string; strength: string }>,
) {
  const lines = await tx.stockCountLine.findMany({
    where: {
      // Any batch of the product: the counted one can be empty now, and then this sale takes from the next one.
      productId: { in: data.lines.map((l) => l.productId) },
      countedAt: { gt: saneTime(data.at) },
      count: { branchId, status: { in: ["DONE", "WAITING", "OPEN"] } },
    },
    select: { productId: true },
  });
  return [...new Set(lines.map((l) => l.productId))].map(
    (id) =>
      `${fullName(products.get(id)!)} was counted after this sale, but before the sale arrived. Please count it again.`,
  );
}

/** Two computers with a copy of the same letter (a copied disk) could make the same number. Both sales are kept. */
async function freeNumber(tx: Tx, number: string, live: boolean, problems: string[]) {
  for (let i = 1; ; i++) {
    const n = i === 1 ? number : `${number}-${i}`;
    if (!(await tx.sale.findUnique({ where: { number: n }, select: { id: true } }))) return n;
    if (live) fail(409, `Receipt number ${number} is used already. Please open the page again.`);
    if (i === 1) problems.push(`Receipt number ${number} was used two times.`);
  }
}

async function tellActivity(
  reg: Register,
  worker: CurrentUser,
  sale: Sale,
  data: SaleData,
  products: Map<string, { name: string; strength: string }>,
) {
  const expired = data.lines.filter((l) => l.expiredOk);
  const base = { user: worker, entity: "sale", entityId: sale.id, branchId: reg.branchId };
  if (expired.length)
    await logActivity({
      ...base,
      action: "sale.expired",
      summary: `Saw the red warning and sold expired products: ${expired.map((l) => fullName(products.get(l.productId)!)).join(", ")} (${sale.number})`,
    });
  if (expired.length)
    await tellOwner({
      type: "expired_sold",
      level: "danger",
      title: `Expired product sold: ${fullName(products.get(expired[0].productId)!)}${expired.length > 1 ? ` and ${expired.length - 1} more` : ""}`,
      body: `${worker.name} saw the red warning and sold it (${sale.number}).`,
      link: `/sales/${sale.id}`,
      branchId: reg.branchId,
      permission: "approvals.give",
      key: `expired|${sale.id}`,
    });
  const { bigDiscount, pharmacy } = await getSettings();
  const off = Number(sale.subtotal) ? (Number(sale.discount) / Number(sale.subtotal)) * 100 : 0;
  if (off > bigDiscount)
    await tellOwner({
      type: "big_discount",
      level: "warn",
      title: `Big discount: ${Math.round(off)}% (${formatMoney(sale.discount, { currency: sale.currency, decimals: pharmacy.decimals })})`,
      body: `${worker.name} sold ${sale.number}.${sale.approvedName ? ` ${sale.approvedName} said yes.` : ""}${sale.discountWhy ? ` Why: ${sale.discountWhy}` : ""}`,
      link: `/sales/${sale.id}`,
      branchId: reg.branchId,
      permission: "shifts.view",
      key: `discount|${sale.id}`,
    });
  if (sale.problem)
    await addAlert({
      type: "sale_problem",
      level: "warn",
      title: `Please check sale ${sale.number}`,
      body: sale.problem.split("\n").join(" "),
      link: `/sales/${sale.id}`,
      branchId: reg.branchId,
      permission: "approvals.give",
      key: `problem|${sale.id}`,
    });
  if (sale.approvedName)
    await logActivity({
      ...base,
      action: "sale.discount",
      summary: `${sale.approvedName} said yes to a discount of ${Number(sale.discount)} ${sale.currency} (${sale.number})`,
    });
  if (sale.problem)
    await logActivity({
      ...base,
      action: "sale.problem",
      summary: `A manager must look at sale ${sale.number}: ${sale.problem.split("\n").join(" ")}`,
    });
}
