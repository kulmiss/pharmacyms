// A manager says yes at the counter, with a PIN. The cashier stays logged in.
import { createHmac, timingSafeEqual } from "crypto";
import type { z } from "zod";
import type { Register } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, checkPassword, toCurrentUser, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { inLimit } from "@/lib/sale";
import { getSettings } from "@/lib/settings";
import { openBox } from "./box";
import { many } from "@/lib/plural";
import { signKey } from "./registers";
import { discountOf, startOf, type ApproveInput } from "./rules";

const withRoles = { roles: { orderBy: { name: "asc" } }, branch: true } as const;

/** Who can say yes in this branch: they have the right, and a PIN. */
export async function approversOf(branchId: string, right = "approvals.give") {
  const all = await db.user.findMany({
    where: { active: true, pinHash: { not: null } },
    include: withRoles,
    orderBy: { name: "asc" },
  });
  return all
    .map((u) => toCurrentUser(u, ""))
    .filter((u) => can(u, right) && (u.allBranches || u.branchId === branchId))
    .map((u) => ({ id: u.id, name: u.name, maxDiscount: u.maxDiscount }));
}

const sign = (approverId: string, what: string) =>
  createHmac("sha256", signKey()).update(`approve|${approverId}|${what}`).digest("base64url");

export function isApproval(a: { id: string; token: string }, saleId: string, subtotal: number, discount: number) {
  const [x, y] = [Buffer.from(a.token), Buffer.from(sign(a.id, discountOf(saleId, subtotal, discount)))];
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The locked PIN of a sale that was made without internet. */
export async function isSealedYes(
  reg: Register,
  worker: CurrentUser,
  a: { id: string; sealed?: string },
  saleId: string,
  subtotal: number,
  discount: number,
) {
  const d = a.sealed ? openBox<{ pin: string; what: string }>(a.sealed) : null;
  if (d?.what !== discountOf(saleId, subtotal, discount)) return false;
  return approveDiscount(reg, worker, { saleId, approverId: a.id, pin: String(d.pin), subtotal, discount }).then(
    () => true,
    () => false,
  );
}

/** The selling page was opened without internet: did this worker type the right PIN? */
export async function isSealedStart(worker: CurrentUser, sealed: string, saleId: string) {
  const d = openBox<{ pin: string; what: string }>(sealed);
  if (d?.what !== startOf(saleId)) return false;
  const u = await db.user.findUnique({
    where: { id: worker.id },
    select: { id: true, name: true, pinHash: true },
  });
  return (
    !!u &&
    checkPin(worker, u, String(d.pin)).then(
      () => true,
      () => false,
    )
  );
}

// A PIN is short, so guessing must be slow: after 5 wrong tries the PIN of this manager rests. Each time two times
// longer (15 minutes, 30 minutes, 1 hour ... 1 day). The normal login of the manager is never locked by this.
const TRIES = 5;
type Wrong = { n: number; until: number; rests: number };
const g = globalThis as unknown as { __pharmacymsWrongPins?: Map<string, Wrong> };
const wrongPins = (g.__pharmacymsWrongPins ??= new Map());

/** Checks a PIN. The try counts before the slow check, so many tries at the same moment do not help. */
export async function checkPin(
  worker: CurrentUser,
  u: { id: string; name: string; pinHash: string | null },
  pin: string,
) {
  const w: Wrong = wrongPins.get(u.id) ?? { n: 0, until: 0, rests: 0 };
  if (w.until > Date.now())
    fail(
      429,
      `Too many wrong tries. The PIN of ${u.name} works again in ${many(Math.ceil((w.until - Date.now()) / 60_000), "minute")}.`,
    );
  w.n++;
  if (w.n >= TRIES) {
    w.until = Date.now() + Math.min(15 * 2 ** w.rests, 24 * 60) * 60_000;
    w.rests++;
    w.n = 0;
  }
  wrongPins.set(u.id, w);
  if (u.pinHash && (await checkPassword(pin, u.pinHash))) return void wrongPins.delete(u.id);
  await logActivity({
    user: worker,
    action: "pin.wrong",
    entity: "user",
    entityId: u.id,
    summary: `Typed a wrong PIN of ${u.name} at the counter`,
  });
  fail(403, "The PIN is wrong.");
}

/** A yes to a discount over the limit of the worker. Gives a token that only fits this sale. */
export async function approveDiscount(reg: Register, worker: CurrentUser, d: z.output<typeof ApproveInput>) {
  const u = await db.user.findUnique({ where: { id: d.approverId }, include: withRoles });
  const s = await getSettings();
  const boss = u && toCurrentUser(u, s.pharmacy.timeZone);
  if (!u?.active || !boss || !can(boss, "approvals.give") || !(boss.allBranches || boss.branchId === reg.branchId))
    return fail(403, "This person cannot say yes to discounts here.");
  await checkPin(worker, u, d.pin);
  if (!inLimit(d.subtotal, d.discount, boss.maxDiscount, s.pharmacy.decimals))
    fail(403, `${boss.name} can give ${boss.maxDiscount}% discount at most.`);
  return { id: u.id, name: u.name, token: sign(u.id, discountOf(d.saleId, d.subtotal, d.discount)) };
}
