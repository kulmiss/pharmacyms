import { z } from "zod";
import { route, body, fail } from "@/lib/api";
import { canSeeBranch } from "@/lib/auth";
import { diff, logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { fullName } from "@/modules/products/rules";
import { batchNumber, dayOf, expiryDay, toDate } from "@/modules/stock/rules";

const Schema = z.object({ batchNo: batchNumber, expiry: expiryDay });

/** A typing mistake in the batch number or the expiry date. The old and the new value are in the Activity Log. */
export const PATCH = route({ perm: "stock.receive" }, async ({ req, user, params }) => {
  const data = await body(req, Schema);
  const b = await db.batch.findUniqueOrThrow({ where: { id: params.id }, include: { product: true } });
  if (!canSeeBranch(user, b.branchId)) fail(404, "Not found. It may have been removed. Please open the list again.");
  await db.batch.update({ where: { id: b.id }, data: { batchNo: data.batchNo, expiry: toDate(data.expiry) } });
  const d = diff({ batchNo: b.batchNo, expiry: dayOf(b.expiry) }, data);
  if (d.changed)
    await logActivity({
      user,
      action: "stock.batch",
      entity: "batch",
      entityId: b.id,
      branchId: b.branchId,
      summary: `Corrected a batch of ${fullName(b.product)}`,
      before: d.before,
      after: d.after,
    });
});
