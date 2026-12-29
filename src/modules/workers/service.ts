import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { fail } from "@/lib/api";
import { cleanPhone, normalizePhone, phoneSize } from "@/lib/phone";
import { mergeRoles } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

type Actor = { isSuperAdmin: boolean; allBranches?: boolean; permissions?: string[] };

/** The rules for a phone number typed in this pharmacy. A number of another country needs the + and its code. */
export async function fullPhone(typed: string) {
  const { pharmacy } = await getSettings();
  const here = pharmacy.phoneCode ? normalizePhone(typed, pharmacy) : null;
  if (here) return here;
  const p = cleanPhone(typed);
  const own = pharmacy.phoneCode && p.startsWith(pharmacy.phoneCode);
  if (!own && /^\+[1-9]\d{7,14}$/.test(p)) return p;
  return fail(
    400,
    pharmacy.phoneCode
      ? `The phone number is not right. Please type ${phoneSize(pharmacy)} numbers after ${pharmacy.phoneCode}.`
      : "Please type the full phone number with the country code, like +1 555 010 0200.",
    "phone",
  );
}

/** Check phone, roles and branch for a new or changed worker. */
export async function checkWorker(
  actor: Actor,
  data: { phone?: string; roleIds?: string[]; branchId?: string | null },
  /** The roles the worker has now: they stay, also when the actor may not give them. */
  has: string[] = [],
) {
  let roles: Role[] = [];
  if (data.roleIds) {
    roles = await db.role.findMany({ where: { id: { in: data.roleIds } } });
    if (!roles.length) fail(400, "Please pick a role.", "roleIds");
    if (roles.length !== new Set(data.roleIds).size) fail(400, "This role does not exist.", "roleIds");
    // Nobody (but the super admin) can give a role that is stronger than their own.
    for (const role of roles.filter((r) => !has.includes(r.id))) {
      if (role.isSuperAdmin && !actor.isSuperAdmin) fail(403, "Only the super admin can give the super admin role.");
      if (!canActOn(actor, role)) fail(403, "You cannot give a role that can do more than your own role.");
    }
    if (!mergeRoles(roles).allBranches && !data.branchId) fail(400, "Please pick the worker's branch.", "branchId");
  }
  if (data.branchId && !(await db.branch.findUnique({ where: { id: data.branchId } })))
    fail(400, "This branch does not exist.", "branchId");
  const phone = data.phone ? await fullPhone(data.phone) : undefined;
  return { phone, roles };
}

/** Same rule as checkTarget, but answers yes or no (for buttons). */
export function canActOn(
  actor: Actor,
  target: { allBranches: boolean; isSuperAdmin: boolean; permissions: string[] },
): boolean {
  if (actor.isSuperAdmin) return true;
  const mine = new Set(actor.permissions ?? []);
  return (
    !target.isSuperAdmin && (!target.allBranches || !!actor.allBranches) && target.permissions.every((p) => mine.has(p))
  );
}

/** People can only change workers who can not do more than they can (the owner too). Only the super admin can change everyone. */
export function checkTarget(actor: Actor, target: Parameters<typeof canActOn>[1]) {
  if (canActOn(actor, target)) return;
  fail(
    403,
    actor.allBranches
      ? "This worker can do more than you can. Ask the super admin."
      : "This worker can do more than you can. You cannot change it.",
  );
}

/** Only the super admin sees the super admin. */
export const hideSuperAdmin = (actor: Actor) => (actor.isSuperAdmin ? {} : { roles: { none: { isSuperAdmin: true } } });
