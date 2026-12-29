// Takes broken, lost and expired products out of the stock. Always with a reason.
import { z } from "zod";
import { fail } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { formatStock } from "@/lib/units";
import { fullName } from "@/modules/products/rules";
import { workBranch } from "./branch";
import { lockStock, moveStock } from "./move";
import { REMOVE_REASONS, wholeNumber } from "./rules";

export const TakeOutInput = z
  .object({
    branchId: z.string().nullish(),
    reason: z.enum(REMOVE_REASONS, "Please pick a reason."),
    note: z.string().trim().max(300, "The note is too long (300 letters max).").default(""),
    items: z
      .array(z.object({ batchId: z.string(), qty: wholeNumber("The number") }))
      .min(1)
      .max(500),
  })
  .refine((d) => d.reason !== "Other" || d.note.length >= 3, {
    message: "Please write what happened.",
    path: ["note"],
  });

export async function takeOut(user: CurrentUser, data: z.output<typeof TakeOutInput>) {
  const branchId = await workBranch(user, data.branchId);
  const ids = data.items.map((i) => i.batchId);
  if (new Set(ids).size < ids.length) fail(400, "The same batch is in the list two times.");
  const batches = new Map(
    (
      await db.batch.findMany({
        where: { id: { in: ids }, branchId },
        include: { product: { include: { units: true } } },
      })
    ).map((b) => [b.id, b]),
  );
  if (batches.size < ids.length) fail(404, "A batch does not exist in this branch. Please open the page again.");
  const reason = data.note ? `${data.reason}: ${data.note}` : data.reason;
  await db.$transaction(
    async (tx) => {
      await lockStock(
        tx,
        branchId,
        [...batches.values()].map((b) => b.productId),
      );
      await moveStock(
        tx,
        { branchId, user, kind: "REMOVE", reason },
        data.items.map((i) => {
          const b = batches.get(i.batchId)!;
          return { batchId: b.id, productId: b.productId, qty: -i.qty, cost: b.cost };
        }),
      );
    },
    { timeout: 30_000 },
  );
  const list = data.items.map((i) => {
    const b = batches.get(i.batchId)!;
    return `${formatStock(i.qty, b.product.units)} ${fullName(b.product)}${b.batchNo ? ` (batch ${b.batchNo})` : ""}`;
  });
  await logActivity({
    user,
    action: "stock.remove",
    entity: "stock",
    branchId,
    summary: `Taken out (${reason}): ${list.slice(0, 3).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`,
    after: { products: list, reason },
  });
}
