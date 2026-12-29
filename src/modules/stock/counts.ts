// Counting the stock by hand. The stock changes only after a manager says yes.
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { fail } from "@/lib/api";
import { can, canSeeBranch, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { many } from "@/lib/plural";
import { sameText } from "@/lib/same-text";
import { workBranch } from "./branch";
import { lastCosts } from "./deliveries";
import { findOrMakeBatch, lockStock, moveStock } from "./move";
import { batchNumber, expiryDay, MAX_QTY } from "./rules";

export const NewCount = z.object({
  branchId: z.string().nullish(),
  title: z.string().trim().max(80, "The name is too long (80 letters max).").default(""),
  group: z.string().max(60).default(""),
  shelf: z.string().trim().max(40).default(""),
});
const counted = z
  .number({ message: "Please type how many you counted." })
  .int("Please type a whole number.")
  .min(0, "The number cannot be less than 0.")
  .max(MAX_QTY, "This number is too big.");
export const CountLine = z.object({ lineId: z.string(), counted: counted.nullable() });
export const FoundBatch = z.object({ productId: z.string(), batchNo: batchNumber, expiry: expiryDay, counted });

export async function openCount(user: CurrentUser, data: z.output<typeof NewCount>) {
  const branchId = await workBranch(user, data.branchId);
  const batches = await db.$queryRaw<{ id: string; productId: string }[]>`
    SELECT b.id, b."productId" FROM "Batch" b JOIN "Product" p ON p.id = b."productId"
    LEFT JOIN "ProductPlace" pl ON pl."productId" = p.id AND pl."branchId" = b."branchId"
    WHERE b."branchId" = ${branchId} AND b.qty <> 0
      AND (${data.group} = '' OR p."groupName" = ${data.group})
      AND (${data.shelf} = '' OR lower(coalesce(pl.shelf, p.shelf)) = lower(${data.shelf}))`;
  if (!batches.length) fail(400, "There is no stock to count here. Please pick another group or shelf.");
  const what = [data.group, data.shelf && `Shelf ${data.shelf}`].filter(Boolean).join(", ");
  const count = await db.$transaction(
    async (tx) => {
      const c = await tx.stockCount.create({
        data: { branchId, title: data.title || what || "All products", userId: user.id, userName: user.name },
      });
      await tx.stockCountLine.createMany({
        data: batches.map((b) => ({ countId: c.id, productId: b.productId, batchId: b.id })),
      });
      return c;
    },
    { timeout: 60_000 },
  );
  await logActivity({
    user,
    action: "count.create",
    entity: "count",
    entityId: count.id,
    branchId,
    summary: `Started stock count ${count.number}: ${count.title}`,
  });
  return count;
}

/** The count, when this person may see it. */
export async function readCount(user: CurrentUser, id: string) {
  const c = await db.stockCount.findUniqueOrThrow({ where: { id } });
  if (!canSeeBranch(user, c.branchId)) fail(404, "Not found. It may have been removed. Please open the list again.");
  return c;
}

/** Only an open count can change. The lock makes "send" and "type a number" wait for each other. */
async function openOnly(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "StockCount" WHERE id = ${id} FOR UPDATE`;
  const c = await tx.stockCount.findUniqueOrThrow({ where: { id } });
  if (c.status !== "OPEN") fail(409, "This count is closed. Nobody can change its numbers now.");
  return c;
}

/** One counted number. The number of the system at this moment is saved with it: sales after that make no mistake. */
export async function saveCounted(user: CurrentUser, id: string, line: z.output<typeof CountLine>) {
  const c = await readCount(user, id);
  return db.$transaction(async (tx) => {
    await openOnly(tx, id);
    const old = await tx.stockCountLine.findFirst({ where: { id: line.lineId, countId: id } });
    if (!old) return fail(404, "This line does not exist. Please open the page again.");
    await lockStock(tx, c.branchId, [old.productId]); // a sale or a yes to another count is saved first
    const batch = await tx.batch.findUniqueOrThrow({ where: { id: old.batchId } });
    return tx.stockCountLine.update({
      where: { id: old.id },
      data:
        line.counted === null
          ? { counted: null, expected: null, countedAt: null }
          : { counted: line.counted, expected: batch.qty, countedAt: new Date() },
    });
  });
}

/** A batch on the shelf that is not in the system. */
export async function addFound(user: CurrentUser, id: string, data: z.output<typeof FoundBatch>) {
  const c = await readCount(user, id);
  await db.product.findUniqueOrThrow({ where: { id: data.productId } });
  return db.$transaction(async (tx) => {
    await openOnly(tx, id);
    await lockStock(tx, c.branchId, [data.productId]);
    const near = await tx.batch.findFirst({
      where: {
        branchId: c.branchId,
        productId: data.productId,
        batchNo: sameText(data.batchNo),
        expiry: data.expiry ? new Date(`${data.expiry}T00:00:00Z`) : null,
      },
      orderBy: { qty: "desc" },
    });
    const cost = (await lastCosts(tx, [data.productId], c.branchId)).get(data.productId) ?? 0;
    const batch = near ?? (await findOrMakeBatch(tx, { ...data, branchId: c.branchId, cost }));
    const there = await tx.stockCountLine.findUnique({
      where: { countId_batchId: { countId: id, batchId: batch.id } },
    });
    if (there && there.counted !== null)
      fail(400, "This batch is counted already. Please change its number in the list.");
    const values = { counted: data.counted, expected: batch.qty, countedAt: new Date() };
    return tx.stockCountLine.upsert({
      where: { countId_batchId: { countId: id, batchId: batch.id } },
      create: { countId: id, productId: data.productId, batchId: batch.id, ...values },
      update: values,
    });
  });
}

/** The worker is ready: a manager must look at it now. */
export async function sendCount(user: CurrentUser, id: string) {
  const c = await readCount(user, id);
  await db.$transaction(async (tx) => {
    await openOnly(tx, id);
    if (!(await tx.stockCountLine.count({ where: { countId: id, counted: { not: null } } })))
      fail(400, "Nothing is counted yet. Please type at least one number.");
    await tx.stockCount.update({ where: { id }, data: { status: "WAITING", sentAt: new Date() } });
  });
  await logActivity({
    user,
    action: "count.send",
    entity: "count",
    entityId: id,
    branchId: c.branchId,
    summary: `Stock count ${c.number} is ready for the manager`,
  });
}

export const Decision = z.object({
  /** yes = change the stock. again = the worker must count again. stop = throw this count away. */
  answer: z.enum(["yes", "again", "stop"]),
  note: z.string().trim().max(300, "The note is too long (300 letters max).").default(""),
});

export async function decideCount(user: CurrentUser, id: string, data: z.output<typeof Decision>) {
  const c = await readCount(user, id);
  // The person who counts may stop an own count. Everything else needs the right of a manager.
  if (!can(user, "stock.approve") && !(data.answer === "stop" && c.status === "OPEN" && c.userId === user.id))
    fail(403, "Only a manager can do this.");
  const changed = await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "StockCount" WHERE id = ${id} FOR UPDATE`;
      const now = await tx.stockCount.findUniqueOrThrow({ where: { id } });
      if (now.status === "DONE" || now.status === "CANCELLED")
        fail(409, "Someone else decided about this count already. Please open it again.");
      if (data.answer === "again" && now.status !== "WAITING") fail(409, "This count is still open.");
      if (data.answer === "again") {
        await tx.stockCount.update({
          where: { id },
          data: { status: "OPEN", sentAt: null, decidedNote: data.note, decidedName: user.name },
        });
        return 0;
      }
      let lines = 0;
      if (data.answer === "yes") {
        const all = await tx.stockCountLine.findMany({ where: { countId: id, counted: { not: null } } });
        if (!all.length) fail(400, "Nothing is counted yet. Please type at least one number.");
        await lockStock(
          tx,
          c.branchId,
          all.map((l) => l.productId),
        );
        // Another count may have corrected the same batch after this number was typed. Without this, two workers who
        // count the same shelf would take the difference off two times.
        const since = await tx.$queryRaw<{ id: string; qty: bigint }[]>`
          SELECT l.id, sum(m.qty) AS qty FROM "StockCountLine" l
          JOIN "StockMove" m ON m."batchId" = l."batchId" AND m.kind = 'COUNT' AND m.at > l."countedAt"
          WHERE l."countId" = ${id} AND l.counted IS NOT NULL GROUP BY 1`;
        const corrected = new Map(since.map((s) => [s.id, Number(s.qty)]));
        const diff = all
          .map((l) => ({ ...l, change: l.counted! - l.expected! - (corrected.get(l.id) ?? 0) }))
          .filter((l) => l.change);
        lines = diff.length;
        const batches = await tx.batch.findMany({
          where: { id: { in: diff.map((l) => l.batchId) } },
          select: { id: true, cost: true },
        });
        const cost = new Map(batches.map((b) => [b.id, b.cost]));
        await moveStock(
          tx,
          // "below": something was sold after the counting, so the number can go below 0 for a moment.
          { branchId: c.branchId, user, kind: "COUNT", refId: id, reason: `Count ${c.number}`, below: true },
          diff.map((l) => ({
            batchId: l.batchId,
            productId: l.productId,
            qty: l.change,
            cost: cost.get(l.batchId)!,
          })),
        );
      }
      await tx.stockCount.update({
        where: { id },
        data: {
          status: data.answer === "yes" ? "DONE" : "CANCELLED",
          decidedAt: new Date(),
          decidedName: user.name,
          decidedNote: data.note,
        },
      });
      return lines;
    },
    { timeout: 120_000 },
  );
  const words = {
    yes: `Said yes to stock count ${c.number}: ${many(changed, "number")} changed`,
    again: `Stock count ${c.number} must be counted again`,
    stop: `Stopped stock count ${c.number}`,
  };
  await logActivity({
    user,
    action: `count.${data.answer}`,
    entity: "count",
    entityId: id,
    branchId: c.branchId,
    summary: words[data.answer],
    after: data.note ? { note: data.note } : undefined,
  });
}
