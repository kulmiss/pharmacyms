// The cash boxes that are open now: money that goes out (returns, small costs, suppliers) comes from one of them.
import { fail } from "@/lib/api";
import { canSeeBranch, type CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { Tx } from "@/modules/stock/move";

export async function openBoxes(user: CurrentUser, branchId: string | null) {
  const shifts = await db.shift.findMany({
    where: {
      closedAt: null,
      ...(user.allBranches ? (branchId ? { branchId } : {}) : { branchId: user.branchId ?? "" }),
    },
    orderBy: { openedAt: "desc" },
    take: 200,
  });
  const regs = await db.register.findMany({ where: { id: { in: shifts.map((s) => s.registerId) } } });
  return shifts.map((s) => ({
    id: s.id,
    branchId: s.branchId,
    userName: s.userName,
    mine: s.userId === user.id,
    letter: regs.find((r) => r.id === s.registerId)?.letter ?? "",
    openedAt: s.openedAt,
  }));
}

/** Nobody closes this shift while money goes out of it. Call it after all other locks. */
export async function useBox(tx: Tx, user: CurrentUser, shiftId: string, branchId?: string) {
  await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${shiftId} FOR UPDATE`;
  const s = await tx.shift.findUnique({ where: { id: shiftId } });
  if (!s || !canSeeBranch(user, s.branchId) || (branchId && s.branchId !== branchId))
    return fail(400, "This cash box does not exist. Please pick another one.", "shiftId");
  if (s.closedAt) return fail(409, "This shift was closed a moment ago. Please pick another cash box.", "shiftId");
  return s;
}
