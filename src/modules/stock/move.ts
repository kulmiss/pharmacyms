// The ONLY place that changes the stock. Every change is saved: who, when, why and how much.
import type { Batch, Prisma } from "@prisma/client";
import { fail } from "@/lib/api";
import { formatStock } from "@/lib/units";
import { sameText } from "@/lib/same-text";
import { fullName } from "@/modules/products/rules";
import { dayOf, toDate, type MoveKind } from "./rules";

export type Tx = Prisma.TransactionClient;
type Who = { id: string; name: string };

/**
 * Everybody who changes the same product in the same branch waits here for each other. Always in the same order,
 * so two people never wait for each other for ever. Call it before reading the numbers.
 */
export async function lockStock(tx: Tx, branchId: string, productIds: string[]) {
  const keys = [...new Set(productIds)].sort().map((p) => `stock|${branchId}|${p}`);
  for (const key of keys) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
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
  const sums = await tx.batch.groupBy({
    by: ["productId"],
    where: { branchId: o.branchId, productId: { in: products } },
    _sum: { qty: true },
  });
  const after = new Map(sums.map((s) => [s.productId, s._sum.qty ?? 0]));
  const rows: Prisma.StockMoveCreateManyInput[] = [];
  for (const m of list) {
    const done = await tx.batch.updateMany({
      where: {
        id: m.batchId,
        branchId: o.branchId,
        productId: m.productId,
        ...(m.qty < 0 && !o.below ? { qty: { gte: -m.qty } } : {}),
      },
      data: { qty: { increment: m.qty } },
    });
    if (!done.count) await notEnough(tx, m);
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
      cost: b.cost,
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
