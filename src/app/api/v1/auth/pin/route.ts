import { z } from "zod";
import { ApiError, body, clientIp, fail, route } from "@/lib/api";
import { checkPassword, hashPassword } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { countWrong, failIfLocked } from "@/modules/auth/two-step";
import { makePinCheck } from "@/modules/sales/box";
import { pinProblem } from "@/modules/sales/rules";

const Schema = z.object({ password: z.string().min(1, "Type your password."), pin: z.string().max(20) });

export const GET = route({}, async ({ user }) => ({
  hasPin: !!(await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { pinHash: true } })).pinHash,
}));

/** The own PIN: a short number for the counter. The password is asked, so nobody sets it at an open computer. */
export const POST = route({}, async ({ req, user }) => {
  const { password, pin } = await body(req, Schema);
  const wrong = pinProblem(pin);
  if (wrong) fail(400, wrong, "pin");
  const u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  await failIfLocked(u.lockedAt);
  if (!(await checkPassword(password, u.passwordHash)))
    await countWrong(u, clientIp(req), "password").catch((e) => {
      if (e instanceof ApiError && e.status === 401) fail(400, "Your password is wrong.", "password");
      throw e;
    });
  await db.user.update({
    where: { id: u.id },
    data: { pinHash: await hashPassword(pin), pinCheck: await makePinCheck(pin) },
  });
  await logActivity({
    user,
    action: "pin.set",
    entity: "user",
    entityId: u.id,
    summary: "Set a new PIN for the counter",
  });
  return { ok: true };
});
