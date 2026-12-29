import { z } from "zod";
import { body, fail, route } from "@/lib/api";
import { canSeeBranch } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";

const Schema = z.object({
  name: z.string().trim().max(60, "The name is too long (60 letters max).").optional(),
  active: z.boolean().optional(),
});

export const PATCH = route({ perm: "settings.manage", feature: "sales" }, async ({ req, user, params }) => {
  const d = await body(req, Schema);
  const before = await db.register.findUniqueOrThrow({ where: { id: params.id } });
  if (!canSeeBranch(user, before.branchId)) fail(404, "This computer does not exist.");
  const r = await db.register.update({ where: { id: before.id }, data: d });
  const turned = r.active !== before.active;
  await logActivity({
    user,
    action: turned ? (r.active ? "register.on" : "register.off") : "register.update",
    entity: "register",
    entityId: r.id,
    branchId: r.branchId,
    summary: turned
      ? `Computer ${r.letter} turned ${r.active ? "on" : "off"} for selling`
      : `Computer ${r.letter} has the name "${r.name}"`,
  });
  return { ok: true };
});
