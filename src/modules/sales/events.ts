import type { Register } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, toCurrentUser, type CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isOn } from "@/lib/features";
import { getSettings } from "@/lib/settings";
import { counterProducts } from "./catalog";
import { isWorkerToken } from "./registers";
import type { SellEvent } from "./rules";
import { saveSale } from "./save";
import { closeShift, expectedCash, openShift } from "./shifts";

/**
 * Saves one thing from the counter. "user" is who is logged in now. The thing itself can be from another worker, who
 * worked on this computer when there was no internet: the token shows that.
 */
export async function sellEvent(reg: Register, user: CurrentUser, e: SellEvent) {
  const worker = await workerOf(reg, user, e);
  if (e.type === "sale") {
    if (!e.data.offline && !(await isOn("sales"))) fail(403, "This feature is turned off.");
    const { sale, productIds } = await saveSale(reg, worker, e.data);
    return {
      type: e.type,
      sale: { id: sale.id, number: sale.number, problem: !!sale.problem },
      /** The stock after this sale, so the screen is right at once. */
      products: await counterProducts(reg.branchId, productIds),
    };
  }
  // A shift from before that arrives late is always kept: only for live ones we are strict.
  if (!can(worker, "shifts.do") && worker.id === user.id) fail(403, "You are not allowed to open and close shifts.");
  const shift = e.type === "open" ? await openShift(reg, worker, e.data) : await closeShift(reg, worker, e.data);
  const cash = await expectedCash(db, shift.id);
  return {
    type: e.type,
    shift: {
      id: shift.id,
      closed: !!shift.closedAt,
      // The cashier sees the difference after the counting, never before.
      ...(shift.closedAt ? { ...cash, counted: Number(shift.countedCash), difference: Number(shift.difference) } : {}),
    },
  };
}

async function workerOf(reg: Register, user: CurrentUser, e: SellEvent) {
  const { id, token } = e.data.worker;
  if (id === user.id) return user;
  if (!isWorkerToken(token, id, reg.id))
    return fail(403, "This was made by another worker. Please log in as this worker.");
  const u = await db.user.findUnique({
    where: { id },
    include: { roles: { orderBy: { name: "asc" } }, branch: true },
  });
  if (!u) return fail(400, "This worker does not exist.");
  const worker = toCurrentUser(u, (await getSettings()).pharmacy.timeZone);
  // Turned off in the meantime: the sale is kept, and a manager sees that this person may not sell.
  return u.active ? worker : { ...worker, permissions: [], isSuperAdmin: false };
}
