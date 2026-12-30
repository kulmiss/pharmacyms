// Products that go from one branch to another: sent, on the way, received.
import { z } from "zod";
import { fail } from "@/lib/api";
import { canSeeBranch, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { roundTo } from "@/lib/money";
import { many } from "@/lib/plural";
import { workBranch } from "./branch";
import { findOrMakeBatch, lockBatches, lockStock, moveStock, type Move, type Tx } from "./move";
import { dayOf, MAX_QTY, wholeNumber } from "./rules";

export const NewTransfer = z.object({
  fromBranchId: z.string().nullish(),
  toBranchId: z
    .string({ message: "Please pick the branch that gets the products." })
    .min(1, "Please pick the branch that gets the products."),
  note: z.string().trim().max(300, "The note is too long (300 letters max).").default(""),
  items: z
    .array(z.object({ batchId: z.string(), qty: wholeNumber("The number") }))
    .min(1, "Please add at least one product.")
    .max(500, "500 lines at most."),
});

export async function sendTransfer(user: CurrentUser, data: z.output<typeof NewTransfer>) {
  const from = await workBranch(user, data.fromBranchId);
  if (from === data.toBranchId) fail(400, "Please pick another branch.", "toBranchId");
  const to = await db.branch.findUnique({ where: { id: data.toBranchId } });
  if (!to?.active) return fail(400, "This branch does not exist, or it is turned off.", "toBranchId");
  const ids = data.items.map((i) => i.batchId);
  if (new Set(ids).size < ids.length) fail(400, "The same batch is in the list two times.");
  const batches = new Map(
    (await db.batch.findMany({ where: { id: { in: ids }, branchId: from } })).map((b) => [b.id, b]),
  );
  if (batches.size < ids.length) fail(404, "A batch does not exist in this branch. Please open the page again.");
  const t = await db.$transaction(
    async (tx) => {
      await lockStock(
        tx,
        from,
        [...batches.values()].map((b) => b.productId),
      );
      // Read again: maybe somebody corrected the buying price a moment ago.
      for (const b of await tx.batch.findMany({ where: { id: { in: ids } } })) batches.set(b.id, b);
      const row = await tx.transfer.create({
        data: {
          fromBranchId: from,
          toBranchId: to.id,
          note: data.note,
          userId: user.id,
          userName: user.name,
          lines: {
            create: data.items.map((i) => {
              const b = batches.get(i.batchId)!;
              return {
                productId: b.productId,
                batchId: b.id,
                batchNo: b.batchNo,
                expiry: b.expiry,
                cost: b.cost,
                qty: i.qty,
              };
            }),
          },
        },
      });
      await moveStock(
        tx,
        { branchId: from, user, kind: "SEND", refId: row.id, reason: `To ${to.name}` },
        data.items.map((i) => {
          const b = batches.get(i.batchId)!;
          return { batchId: b.id, productId: b.productId, qty: -i.qty, cost: b.cost };
        }),
      );
      return row;
    },
    { timeout: 60_000 },
  );
  await logActivity({
    user,
    action: "transfer.send",
    entity: "transfer",
    entityId: t.id,
    branchId: from,
    summary: `Sent ${many(data.items.length, "line")} to ${to.name} (transfer ${t.number})`,
  });
  return t;
}

export async function readTransfer(user: CurrentUser, id: string) {
  const t = await db.transfer.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  if (!canSeeBranch(user, t.fromBranchId) && !canSeeBranch(user, t.toBranchId))
    fail(404, "Not found. It may have been removed. Please open the list again.");
  return t;
}

export const ReceiveInput = z.object({
  note: z.string().trim().max(300, "The note is too long (300 letters max).").default(""),
  /** Only the lines where another number came. */
  came: z.array(z.object({ lineId: z.string(), qty: z.number().int().min(0).max(MAX_QTY) })).default([]),
});

/** One person closes the transfer. A second click, or a second person, gets a message. Call lockStock first. */
async function close(tx: Parameters<typeof lockStock>[0], id: string, status: string, user: CurrentUser, note: string) {
  const done = await tx.transfer.updateMany({
    where: { id, status: "SENT" },
    data: { status, doneAt: new Date(), doneName: user.name, doneNote: note },
  });
  if (!done.count) fail(409, "This transfer is closed already. Please open it again.");
}

export async function receiveTransfer(user: CurrentUser, id: string, data: z.output<typeof ReceiveInput>) {
  const t = await readTransfer(user, id);
  if (!canSeeBranch(user, t.toBranchId)) fail(403, "Only the branch that gets the products can do this.");
  const came = new Map(data.came.map((c) => [c.lineId, c.qty]));
  let less = 0;
  for (const l of t.lines) {
    const n = came.get(l.id) ?? l.qty;
    if (n > l.qty)
      fail(400, "More came than was sent. Please check the numbers. Put extra products in with a stock count.");
    less += l.qty - n;
  }
  if (less && data.note.length < 3) fail(400, "Not everything came. Please write what happened.", "note");
  await db.$transaction(
    async (tx) => {
      await lockStock(
        tx,
        t.toBranchId,
        t.lines.map((l) => l.productId),
      );
      await close(tx, id, "RECEIVED", user, data.note);
      const moves: Move[] = [];
      // Read again: maybe somebody corrected the buying price a moment ago (see newPriceFollows).
      for (const l of await tx.transferLine.findMany({ where: { transferId: id }, orderBy: { id: "asc" } })) {
        const qty = came.get(l.id) ?? l.qty;
        await tx.transferLine.update({ where: { id: l.id }, data: { receivedQty: qty } });
        if (!qty) continue;
        const old = await tx.batch.findUnique({ where: { id: l.batchId }, select: { supplierId: true } });
        const batch = await findOrMakeBatch(tx, {
          branchId: t.toBranchId,
          productId: l.productId,
          batchNo: l.batchNo,
          expiry: dayOf(l.expiry),
          cost: Number(l.cost),
          supplierId: old?.supplierId,
        });
        moves.push({ batchId: batch.id, productId: l.productId, qty, cost: l.cost });
      }
      await moveStock(
        tx,
        { branchId: t.toBranchId, user, kind: "ARRIVE", refId: id, reason: `Transfer ${t.number}` },
        moves,
      );
    },
    { timeout: 60_000 },
  );
  await logActivity({
    user,
    action: less ? "transfer.receive_less" : "transfer.receive",
    entity: "transfer",
    entityId: id,
    branchId: t.toBranchId,
    summary: `Received transfer ${t.number}${less ? `. Not everything came: ${data.note}` : ""}`,
  });
}

/** Not sent after all: the products go back in the stock of the first branch. */
export async function cancelTransfer(user: CurrentUser, id: string, note: string) {
  const t = await readTransfer(user, id);
  if (!canSeeBranch(user, t.fromBranchId)) fail(403, "Only the branch that sent the products can do this.");
  await db.$transaction(
    async (tx) => {
      await lockStock(
        tx,
        t.fromBranchId,
        t.lines.map((l) => l.productId),
      );
      await close(tx, id, "CANCELLED", user, note);
      await moveStock(
        tx,
        { branchId: t.fromBranchId, user, kind: "SEND", refId: id, reason: `Transfer ${t.number} was stopped` },
        t.lines.map((l) => ({ batchId: l.batchId, productId: l.productId, qty: l.qty, cost: l.cost })),
      );
    },
    { timeout: 60_000 },
  );
  await logActivity({
    user,
    action: "transfer.cancel",
    entity: "transfer",
    entityId: id,
    branchId: t.fromBranchId,
    summary: `Stopped transfer ${t.number}${note ? `: ${note}` : ""}`,
  });
}

/**
 * Call it before newPriceFollows, and before any batch changes. Takes all transfers of these batches, then all batches
 * that are the same (also in the other branches). Nobody who receives, stops, sells or counts them can block us half way.
 */
export async function lockFollowers(tx: Tx, batchIds: string[]) {
  if (!batchIds.length) return;
  await tx.$queryRaw`
    SELECT 1 AS ok FROM "Transfer" WHERE status <> 'CANCELLED' AND id IN (
      SELECT l."transferId" FROM "TransferLine" l JOIN "Batch" b ON b."productId" = l."productId"
        AND lower(b."batchNo") = lower(l."batchNo") AND b.expiry IS NOT DISTINCT FROM l.expiry
      WHERE b.id = ANY(${batchIds})) ORDER BY id FOR UPDATE`;
  const same = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT x.id FROM "Batch" x JOIN "Batch" b ON b."productId" = x."productId"
      AND lower(b."batchNo") = lower(x."batchNo") AND b.expiry IS NOT DISTINCT FROM x.expiry
    WHERE b.id = ANY(${batchIds})`;
  await lockBatches(
    tx,
    same.map((b) => b.id),
  );
}

export type NewPrice = {
  batchId: string;
  /** How much one smallest unit costs more now. Below 0 = less. */
  more: number;
};
/**
 * The buying price of a batch was corrected. A part of it can be in another branch already, or on the way there: that
 * part gets the new price too. Before, a stock worker received new products (price 0), sent them to another branch,
 * and there the profit was wrong for ever, also after the manager typed the right price.
 */
export async function newPriceFollows(
  tx: Tx,
  changed: NewPrice[],
  supplier?: { old: string | null; now: string | null },
) {
  const seen = new Set(changed.map((c) => c.batchId)); // products that came back to the first branch: only one time
  const todo = [...changed];
  for (let c = todo.shift(); c; c = todo.shift()) {
    const lines = await tx.transferLine.findMany({
      where: { batchId: c.batchId, transfer: { status: { not: "CANCELLED" } } },
      orderBy: [{ transferId: "asc" }, { id: "asc" }],
    });
    for (const l of lines) {
      // Nobody receives it at this moment.
      const [t] = await tx.$queryRaw<{ status: string; toBranchId: string }[]>`
        SELECT status, "toBranchId" FROM "Transfer" WHERE id = ${l.transferId} FOR UPDATE`;
      if (t.status === "SENT")
        await tx.transferLine.update({ where: { id: l.id }, data: { cost: roundTo(Number(l.cost) + c.more, 6) } });
      if (t.status !== "RECEIVED" || !l.receivedQty) continue;
      const came = { kind: "ARRIVE", refId: l.transferId, qty: l.receivedQty };
      const arrived = await tx.batch.findMany({
        where: { branchId: t.toBranchId, productId: l.productId, moves: { some: came } },
        take: 50,
      });
      // The number or the date of the batch can be corrected there later. Then it is the only one that came.
      const there =
        arrived.find(
          (b) => b.batchNo.toLowerCase() === l.batchNo.toLowerCase() && dayOf(b.expiry) === dayOf(l.expiry),
        ) ?? (arrived.length === 1 ? arrived[0] : null);
      if (!there || seen.has(there.id)) continue;
      seen.add(there.id);
      // The batch there can also have products from other deliveries. Then the price is the middle of them.
      const [n] = await tx.$queryRaw<{ mine: bigint; all: bigint }[]>`
        SELECT coalesce(sum(m.qty) FILTER (WHERE m.kind = 'ARRIVE' AND EXISTS (SELECT 1 FROM "TransferLine" x
            WHERE x."transferId" = m."refId" AND x."batchId" = ${c.batchId} AND x."receivedQty" = m.qty)), 0) AS mine, sum(m.qty) AS all
        FROM "StockMove" m WHERE m."batchId" = ${there.id} AND m.kind IN ('START', 'RECEIVE', 'ARRIVE')`;
      const more = (c.more * Number(n.mine)) / Number(n.all);
      await tx.batch.update({
        where: { id: there.id },
        data: {
          cost: roundTo(Math.max(0, Number(there.cost) + more), 6),
          ...(supplier && there.supplierId === supplier.old && n.mine === n.all ? { supplierId: supplier.now } : {}),
        },
      });
      todo.push({ batchId: there.id, more });
    }
  }
}
