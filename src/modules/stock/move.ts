// The ONLY place that changes the stock. Every change is saved: who, when, why and how much.
import type { Batch, Prisma } from "@prisma/client";
import { fail } from "@/lib/api";
import { roundTo } from "@/lib/money";
import { formatStock } from "@/lib/units";
import { sameText } from "@/lib/same-text";
import { fullName } from "@/modules/products/rules";
import { dayOf, toDate, type MoveKind } from "./rules";

export type Tx = Prisma.TransactionClient;
type Who = { id: string; name: string };

/**
 * The products share this many locks. The database has room for a few thousand locks only: with one lock for each
 * product, a branch with more than about 13,000 products could not save its first stock or a count of everything.
 */
const LOCKS = 1024;
export const lockNumber = (productId: string) => {
  let n = 0;
  for (let i = 0; i < productId.length; i++) n = (Math.imul(n, 31) + productId.charCodeAt(i)) | 0;
  return (n >>> 0) % LOCKS;
};

/**
 * Everybody who changes the same product in the same branch waits here for each other. Always in the same order,
 * so two people never wait for each other for ever. Call it before reading the numbers, and one time only.
 */
export async function lockStock(tx: Tx, branchId: string, productIds: string[]) {
  const numbers = [...new Set(productIds.map(lockNumber))].sort((a, b) => a - b);
  for (const n of numbers)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stock|${branchId}`}), ${n}::int)`;
}

/**
 * A corrected buying price also changes batches in other branches (see newPriceFollows), without the lock of the stock
 * there. So everybody takes the batches in the same order: else a sale and the correction waited for each other for ever.
 */
export async function lockBatches(tx: Tx, ids: string[]) {
  if (ids.length > 1) await tx.$queryRaw`SELECT 1 AS ok FROM "Batch" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
}

export type Move = { batchId: string; productId: string; qty: number; cost: Prisma.Decimal | number };

/**
 * Changes the numbers and writes the history. qty: + in, - out. Call lockStock first.
 * below = the stock may go below 0 (only for sales that were made without internet: they are always kept).
 */
export async function moveStock(
  tx: Tx,
  o: { branchId: string; user: Who; kind: MoveKind; reason?: string; refId?: string; at?: Date; below?: boolean },
  moves: Move[],
) {
  const list = moves.filter((m) => m.qty);
  if (!list.length) return;
  const products = [...new Set(list.map((m) => m.productId))];
  await lockBatches(tx, [...new Set(list.map((m) => m.batchId))]);
  const sums = await tx.batch.groupBy({
    by: ["productId"],
    where: { branchId: o.branchId, productId: { in: products } },
    _sum: { qty: true },
  });
  const after = new Map(sums.map((s) => [s.productId, s._sum.qty ?? 0]));
  const rows: Prisma.StockMoveCreateManyInput[] = [];
  const together = list.length > 50 && (o.below || list.every((m) => m.qty > 0));
  if (together) await addMany(tx, o.branchId, list);
  for (const m of list) {
    const done =
      together ||
      (await tx.batch.updateMany({
        where: {
          id: m.batchId,
          branchId: o.branchId,
          productId: m.productId,
          ...(m.qty < 0 && !o.below ? { qty: { gte: -m.qty } } : {}),
        },
        data: { qty: { increment: m.qty } },
      }));
    if (done !== true && !done.count) await notEnough(tx, m);
    const now = (after.get(m.productId) ?? 0) + m.qty;
    after.set(m.productId, now);
    rows.push({
      branchId: o.branchId,
      productId: m.productId,
      batchId: m.batchId,
      kind: o.kind,
      qty: m.qty,
      after: now,
      cost: m.cost,
      reason: o.reason ?? "",
      refId: o.refId ?? "",
      userId: o.user.id,
      userName: o.user.name,
      ...(o.at ? { at: o.at } : {}),
    });
  }
  await tx.stockMove.createMany({ data: rows });
}

/** Many batches at once, when no number can be too small: one by one, 18,000 products took a minute. */
async function addMany(tx: Tx, branchId: string, list: Move[]) {
  const sums = new Map<string, Move>();
  for (const m of list) sums.set(m.batchId, { ...m, qty: (sums.get(m.batchId)?.qty ?? 0) + m.qty });
  const all = [...sums.values()];
  const done = await tx.$executeRaw`
    UPDATE "Batch" b SET qty = b.qty + m.qty, "updatedAt" = ${new Date().toISOString().slice(0, -1)}::timestamp
    FROM unnest(${all.map((m) => m.batchId)}::text[], ${all.map((m) => m.productId)}::text[], ${all.map((m) => m.qty)}::int[])
      AS m(id, "productId", qty)
    WHERE b.id = m.id AND b."productId" = m."productId" AND b."branchId" = ${branchId}`;
  if (done !== all.length) fail(404, "A batch does not exist any more. Please open the page again.");
}

async function notEnough(tx: Tx, m: Move): Promise<never> {
  const b = await tx.batch.findUnique({
    where: { id: m.batchId },
    include: { product: { select: { name: true, strength: true, units: true } } },
  });
  if (!b) return fail(404, "This batch does not exist any more. Please open the page again.");
  return fail(
    409,
    `There is not enough "${fullName(b.product)}"${b.batchNo ? ` (batch ${b.batchNo})` : ""}. In stock: ${formatStock(b.qty, b.product.units)}. Someone may have used it a moment ago.`,
  );
}

type BatchInput = {
  branchId: string;
  productId: string;
  batchNo: string;
  expiry: string | null;
  cost: number;
  supplierId?: string | null;
};
/** The batch with this number, date and buying price. A new one when there is none. Call lockStock first. */
export async function findOrMakeBatch(tx: Tx, b: BatchInput): Promise<Batch> {
  const same = await tx.batch.findFirst({
    where: {
      branchId: b.branchId,
      productId: b.productId,
      batchNo: sameText(b.batchNo),
      expiry: toDate(b.expiry),
      // Never a plain number here: the database library looks for 8.345000000000001 instead of 8.345, and finds nothing.
      cost: String(roundTo(b.cost, 6)),
      supplierId: b.supplierId ?? null,
    },
  });
  return (
    same ??
    tx.batch.create({
      data: {
        branchId: b.branchId,
        productId: b.productId,
        batchNo: b.batchNo,
        expiry: toDate(b.expiry),
        cost: b.cost,
        supplierId: b.supplierId ?? null,
      },
    })
  );
}

/** The same for many batches at once, in the same order. Two lines with the same batch give the same one. */
export async function findOrMakeBatches(tx: Tx, branchId: string, list: Omit<BatchInput, "branchId">[]) {
  if (list.length <= 50) {
    const out: Batch[] = [];
    for (const b of list) out.push(await findOrMakeBatch(tx, { ...b, branchId }));
    return out;
  }
  type Parts = { productId: string; batchNo: string; expiry: string | null; cost: number; supplierId?: string | null };
  const key = (b: Parts) =>
    JSON.stringify([b.productId, b.batchNo.toLowerCase(), b.expiry, Number(b.cost), b.supplierId ?? null]);
  const there = await tx.batch.findMany({
    where: { branchId, productId: { in: [...new Set(list.map((b) => b.productId))] } },
  });
  const known = new Map(there.map((b) => [key({ ...b, cost: Number(b.cost), expiry: dayOf(b.expiry) }), b]));
  const fresh = new Map(list.filter((b) => !known.has(key(b))).map((b) => [key(b), b]));
  const made = await tx.batch.createManyAndReturn({
    data: [...fresh.values()].map((b) => ({
      branchId,
      productId: b.productId,
      batchNo: b.batchNo,
      expiry: toDate(b.expiry),
      cost: b.cost,
      supplierId: b.supplierId ?? null,
    })),
  });
  for (const b of made) known.set(key({ ...b, cost: Number(b.cost), expiry: dayOf(b.expiry) }), b);
  return list.map((b) => known.get(key(b)) ?? fail(400, "A batch could not be saved. Please check the lines."));
}

/** A batch for the screen. The buying price only for people who may see it. */
export function toBatch(b: Batch, seeCost: boolean) {
  return {
    id: b.id,
    branchId: b.branchId,
    productId: b.productId,
    batchNo: b.batchNo,
    expiry: dayOf(b.expiry),
    qty: b.qty,
    cost: seeCost ? Number(b.cost) : null,
    createdAt: b.createdAt,
  };
}
