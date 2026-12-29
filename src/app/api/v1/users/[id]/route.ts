import { z } from "zod";
import type { Role, User } from "@prisma/client";
import { route, body, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { canSeeBranch, forgetSessions } from "@/lib/auth";
import { logActivity, diff } from "@/lib/activity";
import { checkWorker, checkTarget } from "@/modules/workers/service";
import { emailAddress } from "@/modules/email/rules";
import { emailAddressChanged } from "@/modules/email/alerts";
import { mergeRoles, needsTwoStepRole } from "@/lib/permissions";

const Schema = z.object({
  name: z.string().trim().min(2).max(100, "The name is too long (100 letters max).").optional(),
  phone: z.string().min(5).max(30).optional(),
  roleIds: z.array(z.string()).min(1, "Please pick a role.").max(20).optional(),
  branchId: z.string().nullable().optional(),
  active: z.boolean().optional(),
  email: emailAddress.optional(),
});

/** What the activity log keeps of a worker: never the password or the secret of the authenticator app. */
const forLog = (u: User & { roles: Role[] }) => ({
  name: u.name,
  phone: u.phone,
  roles: u.roles.map((r) => r.name).sort(),
  branchId: u.branchId,
  active: u.active,
  email: u.email,
});

export const GET = route({ perm: "users.view" }, async ({ user, params }) => {
  const u = await db.user.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      name: true,
      phone: true,
      active: true,
      lockedAt: true,
      lastLoginAt: true,
      totpOnAt: true,
      email: true,
      branchId: true,
      roles: { orderBy: { name: "asc" } },
      branch: true,
      sessions: { select: { id: true, createdAt: true, lastSeenAt: true, userAgent: true, ip: true } },
    },
  });
  // The super admin is hidden from everyone else (like in the list).
  if (!u || !canSeeBranch(user, u.branchId) || (mergeRoles(u.roles).isSuperAdmin && !user.isSuperAdmin))
    fail(404, "Worker not found.");
  return { user: u };
});

export const PATCH = route({ perm: "users.manage" }, async ({ req, user, params }) => {
  const data = await body(req, Schema);
  const before = await db.user.findUniqueOrThrow({ where: { id: params.id }, include: { roles: true } });
  const was = mergeRoles(before.roles);
  if (was.isSuperAdmin && !user.isSuperAdmin) fail(403, "Only the super admin can change this account.");
  if (!canSeeBranch(user, before.branchId)) fail(404, "Worker not found.");
  if (before.id !== user.id) checkTarget(user, was);
  if (data.branchId !== undefined && !canSeeBranch(user, data.branchId))
    fail(403, "You can only move workers inside your own branch.");
  if (before.id === user.id && data.active === false) fail(400, "You cannot turn off your own account.");
  const merged = {
    phone: data.phone,
    roleIds: data.roleIds ?? before.roles.map((r) => r.id),
    branchId: data.branchId !== undefined ? data.branchId : before.branchId,
  };
  const { phone, roles } = await checkWorker(
    user,
    merged,
    before.roles.map((r) => r.id),
  );
  // Nobody takes their own rights away by mistake: then nobody might be left who can give them back.
  if (before.id === user.id && was.isSuperAdmin && !mergeRoles(roles).isSuperAdmin)
    fail(400, "You cannot take away your own super admin role.");
  if (phone && phone !== before.phone && (await db.user.findUnique({ where: { phone } })))
    fail(400, "A worker with this phone already exists.");
  const u = await db.user.update({
    where: { id: params.id },
    data: {
      name: data.name,
      phone: phone ?? undefined,
      roles: data.roleIds && { set: roles.map((r) => ({ id: r.id })) },
      branchId: data.branchId,
      active: data.active,
      email: data.email === undefined ? undefined : data.email || null,
    },
    include: { roles: true },
  });
  emailAddressChanged(u.id, before.email);
  // A worker who leaves is logged out everywhere. Their history stays.
  if (data.active === false) await db.session.deleteMany({ where: { userId: u.id } });
  // New strong rights (owner, or any role that sees all branches) need the second login code: log in again with it.
  if (needsTwoStepRole(mergeRoles(u.roles)) && !needsTwoStepRole(was))
    await db.session.deleteMany({ where: { userId: u.id } });
  forgetSessions(u.id);
  const d = diff(forLog(before) as never, forLog(u) as never);
  if (d.changed)
    await logActivity({
      user,
      action:
        data.active === false
          ? "user.turn_off"
          : data.active === true && !before.active
            ? "user.turn_on"
            : "user.update",
      entity: "user",
      entityId: u.id,
      summary: `${data.active === false ? "Turned off" : "Changed"} worker ${u.name}`,
      before: d.before,
      after: d.after,
      branchId: u.branchId,
    });
  return { ok: true };
});
