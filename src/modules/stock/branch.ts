import { fail } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

/** For lists: one branch, or null = all branches (only for people who see all). */
export function listBranch(user: CurrentUser, asked: string | null): string | null {
  return user.allBranches ? asked || null : (user.branchId ?? "__none__");
}

/** For work that changes something: always one real branch that is open, and that this person may use. */
export async function workBranch(user: CurrentUser, asked: string | null | undefined): Promise<string> {
  let id = asked || user.branchId;
  if (!id) {
    // Most pharmacies have only one branch. Then there is nothing to pick.
    const open = await db.branch.findMany({ where: { active: true }, select: { id: true }, take: 2 });
    if (open.length === 1) id = open[0].id;
  }
  if (!id) return fail(400, "Please pick a branch.", "branchId");
  if (!user.allBranches && id !== user.branchId) return fail(403, "You can only do this in your own branch.");
  const b = await db.branch.findUnique({ where: { id }, select: { active: true } });
  if (!b) return fail(400, "This branch does not exist.", "branchId");
  if (!b.active) return fail(400, "This branch is turned off.", "branchId");
  return id;
}
