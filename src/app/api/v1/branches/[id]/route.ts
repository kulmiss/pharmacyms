import { z } from "zod";
import { route, body, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { BranchFields } from "@/modules/branches/rules";
import { logActivity, diff } from "@/lib/activity";
import { sameText } from "@/lib/same-text";

const Schema = BranchFields.partial().extend({
  active: z.boolean().optional(),
  offReason: z.string().trim().max(300, "The reason is too long (300 letters max).").nullable().optional(),
});

export const PATCH = route({ perm: "branches.manage" }, async ({ req, user, params }) => {
  const data = await body(req, Schema);
  const before = await db.branch.findUniqueOrThrow({ where: { id: params.id } });
  if (
    data.name &&
    (await db.branch.findFirst({
      where: { id: { not: before.id }, name: sameText(data.name) },
      select: { id: true },
    }))
  )
    fail(400, "A branch with this name already exists.", "name");
  if (data.active === true) data.offReason = null;
  const b = await db.branch.update({ where: { id: params.id }, data });
  const d = diff(before as never, b as never);
  const action =
    data.active === false && before.active
      ? "branch.turn_off"
      : data.active === true && !before.active
        ? "branch.turn_on"
        : "branch.update";
  if (d.changed)
    await logActivity({
      user,
      action,
      entity: "branch",
      entityId: b.id,
      summary:
        action === "branch.turn_off"
          ? `Turned off branch ${b.name}`
          : action === "branch.turn_on"
            ? `Turned on branch ${b.name}`
            : `Changed branch ${b.name}`,
      before: d.before,
      after: d.after,
      branchId: b.id,
    });
  return { branch: b };
});
