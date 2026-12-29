// The computers at the counter. Each one has its own letter and its own secret.
import { createHmac, timingSafeEqual } from "crypto";
import { fail } from "@/lib/api";
import { hashToken, newToken, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { workBranch } from "@/modules/stock/branch";
import { nextLetter } from "./rules";

export async function addRegister(user: CurrentUser, branch: string | null, name: string) {
  const branchId = await workBranch(user, branch);
  const secret = newToken();
  const r = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('register-letter'))`;
    // A before Z before AA.
    const [last] = await tx.$queryRaw<{ letter: string }[]>`
      SELECT letter FROM "Register" ORDER BY length(letter) DESC, letter DESC LIMIT 1`;
    return tx.register.create({
      data: {
        branchId,
        name,
        letter: nextLetter(last?.letter ?? null),
        secretHash: hashToken(secret),
        createdBy: user.name,
      },
    });
  });
  await logActivity({
    user,
    action: "register.create",
    entity: "register",
    entityId: r.id,
    branchId,
    summary: `New computer at the counter: ${r.letter}${name ? ` (${name})` : ""}`,
  });
  return { register: r, secret };
}

/** The computer that sends this request, or null. Its id and secret are in the headers. */
export async function registerOf(req: Request) {
  const id = req.headers.get("x-register");
  const secret = req.headers.get("x-register-secret");
  if (!id || !secret) return null;
  const r = await db.register.findUnique({ where: { id } });
  return r && r.secretHash === hashToken(secret) ? r : null;
}
export const needRegister = async (req: Request) =>
  (await registerOf(req)) ?? fail(403, "The system does not know this computer. Please open the selling page again.");

export const signKey = () => process.env.SETTINGS_KEY || process.env.DATABASE_URL || "";
/**
 * Shows that this worker logged in on this computer. Sales that were made without internet arrive later, maybe when
 * another worker is logged in. Without the token, a worker could send a sale in the name of someone else.
 */
export const workerToken = (userId: string, registerId: string) =>
  createHmac("sha256", signKey()).update(`worker|${userId}|${registerId}`).digest("base64url");

export function isWorkerToken(token: string, userId: string, registerId: string) {
  const [a, b] = [Buffer.from(token), Buffer.from(workerToken(userId, registerId))];
  return a.length === b.length && timingSafeEqual(a, b);
}
