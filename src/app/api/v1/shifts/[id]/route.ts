import { z } from "zod";
import { body, fail, route } from "@/lib/api";
import { money } from "@/lib/limits";
import { db } from "@/lib/db";
import { oneShift, shiftFor } from "@/modules/sales/lists";
import { closeShift } from "@/modules/sales/shifts";

export const GET = route({ perm: ["shifts.view", "shifts.do"], feature: "sales" }, async ({ user, params }) => ({
  shift: await oneShift(user, params.id),
}));

const Schema = z.object({ countedCash: money("The money"), note: z.string().trim().max(300).default("") });
/** A manager closes a shift that stayed open: the cashier went home, or the computer is broken. */
export const POST = route({ perm: "shifts.view", feature: "sales" }, async ({ req, user, params }) => {
  const d = await body(req, Schema);
  const s = await shiftFor(user, params.id);
  if (s.closedAt) fail(409, "This shift is closed already.");
  const reg = await db.register.findUniqueOrThrow({ where: { id: s.registerId } });
  await closeShift(reg, user, { id: s.id, at: new Date().toISOString(), worker: { id: user.id, token: "" }, ...d });
  return { shift: await oneShift(user, s.id) };
});
