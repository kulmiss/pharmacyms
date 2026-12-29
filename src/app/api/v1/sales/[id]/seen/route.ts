import { fail, route } from "@/lib/api";
import { canSeeBranch } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";

/** A manager looked at the problem of a sale (sold without internet, stock below zero...). */
export const POST = route({ perm: "approvals.give" }, async ({ user, params }) => {
  const s = await db.sale.findUniqueOrThrow({ where: { id: params.id } });
  if (!canSeeBranch(user, s.branchId)) fail(404, "This sale does not exist.");
  const { count } = await db.sale.updateMany({
    where: { id: s.id, problem: { not: "" }, problemSeen: null },
    data: { problemSeen: user.name },
  });
  if (count)
    await logActivity({
      user,
      action: "sale.seen",
      entity: "sale",
      entityId: s.id,
      branchId: s.branchId,
      summary: `Looked at the problem of sale ${s.number}`,
    });
  return { ok: true };
});
