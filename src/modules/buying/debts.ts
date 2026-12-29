// What we owe the suppliers. A bill is a delivery with a supplier. Money that goes to the supplier (payments, and
// products that we gave back) pays the bills.
import type { Prisma } from "@prisma/client";
import { fail } from "@/lib/api";
import { roundTo } from "@/lib/money";
import { sameText } from "@/lib/same-text";
import type { Tx } from "@/modules/stock/move";

/** Everybody who changes the bills or payments of one supplier waits here. Call it BEFORE lockStock. */
export const lockSupplier = (tx: Tx, supplierId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`supplier|${supplierId}`}, 0))`;

export async function usableSupplier(tx: Tx, id: string, mustBeOn = true) {
  const s = await tx.supplier.findUnique({ where: { id } });
  if (!s) return fail(400, "This supplier does not exist.", "supplierId");
  if (mustBeOn && !s.active) return fail(400, `${s.name} is turned off. Please pick another supplier.`, "supplierId");
  return s;
}

/** The same paper bill two times in the system = we would pay it two times. */
export async function newBillNo(tx: Tx, supplierId: string, billNo: string, own?: string) {
  if (!billNo) return;
  const same = await tx.delivery.findFirst({
    where: { supplierId, billNo: sameText(billNo), ...(own ? { id: { not: own } } : {}) },
    select: { number: true },
  });
  if (same)
    fail(
      409,
      `Bill ${billNo} of this supplier is in the system already (number ${same.number}). Is it the second part of the bill? Then type "${billNo}/2".`,
      "billNo",
    );
}

export type Bill = { id: string; total: number; dueDate: string | null; at: string };
export type PaidMoney = { amount: number; deliveryId: string | null };

/**
 * Which money pays which bill. Money for one bill goes to that bill. What is too much, and money without a bill,
 * goes to the other bills: first the one that must be paid first. left = money that the supplier still has from us.
 */
export function shareMoney(bills: Bill[], money: PaidMoney[]) {
  const paid = new Map(bills.map((b) => [b.id, 0]));
  let left = 0;
  const pay = (b: Bill, amount: number) => {
    const n = Math.min(amount, roundTo(b.total - paid.get(b.id)!, 3));
    if (n <= 0) return amount;
    paid.set(b.id, roundTo(paid.get(b.id)! + n, 3));
    return roundTo(amount - n, 3);
  };
  const byId = new Map(bills.map((b) => [b.id, b]));
  for (const m of money) {
    const own = m.deliveryId ? byId.get(m.deliveryId) : undefined;
    left = roundTo(left + (own ? pay(own, m.amount) : m.amount), 3);
  }
  const first = [...bills].sort(
    (a, b) =>
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.at.localeCompare(b.at) || a.id.localeCompare(b.id),
  );
  for (const b of first) if (left > 0) left = pay(b, left);
  return { paid, left };
}

const isBill = (supplierId: string): Prisma.DeliveryWhereInput => ({ supplierId, kind: { in: ["BUY", "OLD"] } });

/** Writes on each bill how much is paid. Call it after every change of a bill, a payment or a return. */
export async function settle(tx: Tx, supplierId: string) {
  const [bills, payments, returns] = await Promise.all([
    tx.delivery.findMany({
      where: isBill(supplierId),
      select: { id: true, total: true, paid: true, dueDate: true, at: true },
    }),
    tx.supplierPayment.findMany({ where: { supplierId, removedAt: null }, orderBy: [{ at: "asc" }, { id: "asc" }] }),
    tx.supplierReturn.findMany({ where: { supplierId }, orderBy: [{ at: "asc" }, { id: "asc" }] }),
  ]);
  const { paid, left } = shareMoney(
    bills.map((b) => ({
      id: b.id,
      total: Number(b.total),
      dueDate: b.dueDate?.toISOString().slice(0, 10) ?? null,
      at: b.at.toISOString(),
    })),
    [
      ...returns.map((r) => ({ amount: Number(r.total), deliveryId: r.deliveryId })),
      ...payments.map((p) => ({ amount: Number(p.amount), deliveryId: p.deliveryId })),
    ],
  );
  for (const b of bills)
    if (Number(b.paid) !== paid.get(b.id))
      await tx.delivery.update({ where: { id: b.id }, data: { paid: paid.get(b.id) } });
  return { left };
}

export type Debt = { debt: number; overdue: number; bills: number };
/** For each supplier: what we owe, and what should be paid already. Below 0 = the supplier owes us. */
export async function debtsOf(tx: Tx, today: string, o: { supplierId?: string; branchId?: string | null } = {}) {
  const rows = await tx.$queryRaw<{ id: string; owe: unknown; overdue: unknown; bills: bigint }[]>`
    SELECT "supplierId" AS id, sum(total - paid) AS owe, count(*) FILTER (WHERE total > paid) AS bills,
           coalesce(sum(total - paid) FILTER (WHERE "dueDate" < ${today}::date), 0) AS overdue
    FROM "Delivery" WHERE kind IN ('BUY', 'OLD') AND "supplierId" IS NOT NULL
      AND (${o.supplierId ?? null}::text IS NULL OR "supplierId" = ${o.supplierId ?? null})
      AND (${o.branchId ?? null}::text IS NULL OR "branchId" = ${o.branchId ?? null})
    GROUP BY 1`;
  // Money that no bill needed: we paid too much, or gave products back after paying.
  const extra = o.branchId
    ? []
    : await tx.$queryRaw<{ id: string; extra: unknown }[]>`
        SELECT s.id, coalesce((SELECT sum(amount) FROM "SupplierPayment" p WHERE p."supplierId" = s.id AND p."removedAt" IS NULL), 0)
          + coalesce((SELECT sum(total) FROM "SupplierReturn" r WHERE r."supplierId" = s.id), 0)
          - coalesce((SELECT sum(paid) FROM "Delivery" d WHERE d."supplierId" = s.id AND d.kind IN ('BUY', 'OLD')), 0) AS extra
        FROM "Supplier" s WHERE ${o.supplierId ?? null}::text IS NULL OR s.id = ${o.supplierId ?? null}`;
  const out = new Map<string, Debt>(
    rows.map((r) => [r.id, { debt: Number(r.owe), overdue: Number(r.overdue), bills: Number(r.bills) }]),
  );
  for (const e of extra) {
    if (!Number(e.extra)) continue;
    const d = out.get(e.id) ?? { debt: 0, overdue: 0, bills: 0 };
    out.set(e.id, { ...d, debt: roundTo(d.debt - Number(e.extra), 3) });
  }
  return out;
}
