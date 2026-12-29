// The part of an order that a delivery touches: what came and what is still on the way.
import { fail } from "@/lib/api";
import type { Tx } from "@/modules/stock/move";

/**
 * "NO KEY": two people still wait for each other, but a delivery that points to this order can be saved. With a full
 * lock, correcting the bill of one delivery and receiving more of the same order waited for each other for ever.
 */
const lockOrder = (tx: Tx, id: string) =>
  tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR NO KEY UPDATE`;

/** The order, when products can still come. Another worker who receives the same order waits here. */
export async function openOrder(tx: Tx, id: string, branchId: string | null) {
  await lockOrder(tx, id);
  const o = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
  if (!o || (branchId && o.branchId !== branchId)) return fail(404, "This order does not exist in this branch.");
  if (o.status === "DONE") return fail(409, "Everything of this order is here already.");
  if (o.status === "CANCELLED" || o.status === "CLOSED") return fail(409, "This order was stopped.");
  return o;
}

type Line = { id: string; productId: string; unitSize: number; qty: number; gotBase: number };
/**
 * Puts the products that came on the lines of the order. Anything more than the order goes on the last line of the
 * product. Products that nobody ordered are not on the order, and that is fine.
 */
export function shareOut(lines: Line[], came: { productId: string; qty: number }[]) {
  const got = new Map(lines.map((l) => [l.id, l.gotBase]));
  for (const c of came) {
    let left = c.qty;
    const mine = lines.filter((l) => l.productId === c.productId).sort((a, b) => b.unitSize - a.unitSize);
    mine.forEach((l, i) => {
      const open = Math.max(0, l.qty * l.unitSize - got.get(l.id)!);
      const n = i === mine.length - 1 ? left : Math.min(open, left);
      got.set(l.id, got.get(l.id)! + n);
      left -= n;
    });
  }
  return { got, done: lines.every((l) => got.get(l.id)! >= l.qty * l.unitSize) };
}

export async function bookOrder(tx: Tx, orderId: string, came: { productId: string; qty: number }[]) {
  const lines = await tx.purchaseOrderLine.findMany({ where: { orderId } });
  const { got, done } = shareOut(lines, came);
  for (const l of lines)
    if (got.get(l.id) !== l.gotBase)
      await tx.purchaseOrderLine.update({ where: { id: l.id }, data: { gotBase: got.get(l.id) } });
  await tx.purchaseOrder.update({ where: { id: orderId }, data: { status: done ? "DONE" : "PART" } });
}
