import { mergeRoles } from "./permissions";
import { cookies, headers } from "next/headers";
import { createHash, randomBytes } from "crypto";
import { hash as makeHash, verify } from "@node-rs/bcrypt";
import type { Branch, Role, User } from "@prisma/client";
import { db } from "./db";
import { getSettings } from "./settings";

export const SESSION_COOKIE = "pms_session";

/** A login ends after 30 days, also when it is used every day (the login cookie lives as long). */
export const SESSION_DAYS = 30;

export type CurrentUser = {
  id: string;
  name: string;
  phone: string;
  /** The names of all roles of this worker: "Pharmacist, Cashier". */
  roleName: string;
  roleKeys: string[];
  isSuperAdmin: boolean;
  allBranches: boolean;
  permissions: string[];
  branchId: string | null;
  branchName: string | null;
  /** The biggest discount in percent this worker gives without a manager. */
  maxDiscount: number;
  timeZone: string;
  prefs: Record<string, unknown>;
  sessionId: string;
};

export function hashToken(t: string) {
  return createHash("sha256").update(t).digest("hex");
}

// Speed: checking a password is slow on purpose (so nobody can guess fast). This library does it next to the app.
// The one before (bcryptjs) did it inside the app: with 20 logins at once, everybody waited more than 1 second.
// Passwords saved before still work.
export async function hashPassword(p: string) {
  return makeHash(p, { cost: 10 });
}

export async function checkPassword(p: string, hash: string) {
  return verify(p, hash);
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

export async function createSession(userId: string, ua = "", ip = "") {
  const token = newToken();
  await db.session.create({ data: { userId, tokenHash: hashToken(token), userAgent: ua.slice(0, 200), ip } });
  return token;
}

// Short copy of sessions so each click does not hit the database.
// It is kept on globalThis: pages and API parts of the app load their own copy of this file,
// and each copy must see the same list. Otherwise a turned-off worker or a changed role still worked on pages for 4 seconds.
const g = globalThis as unknown as { __pharmacymsSessions?: Map<string, { at: number; user: CurrentUser }> };
const sessionCache = (g.__pharmacymsSessions ??= new Map<string, { at: number; user: CurrentUser }>());
const CACHE_MS = 4000;

export function forgetSessions(userId?: string) {
  if (!userId) return sessionCache.clear();
  for (const [k, v] of sessionCache) if (v.user.id === userId) sessionCache.delete(k);
}

/**
 * Saves small personal choices next to the ones that are there. The database puts them together, so two saves at the
 * same moment (two lists on two screens) both stay. Before, the second one wiped the first.
 */
export async function savePrefs(userId: string, patch: Record<string, unknown>) {
  const [row] = await db.$queryRaw<{ prefs: Record<string, unknown> }[]>`
    UPDATE "User" SET prefs = prefs || ${JSON.stringify(patch)}::jsonb WHERE id = ${userId} RETURNING prefs`;
  forgetSessions(userId);
  return row?.prefs ?? {};
}

/** A worker from the database -> what the system asks about a person everywhere. */
export function toCurrentUser(
  u: User & { roles: Role[]; branch: Branch | null },
  timeZone: string,
  sessionId = "",
): CurrentUser {
  const r = mergeRoles(u.roles);
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    roleName: r.name,
    roleKeys: r.keys,
    isSuperAdmin: r.isSuperAdmin,
    allBranches: r.allBranches,
    permissions: r.permissions,
    maxDiscount: r.maxDiscount,
    branchId: u.branchId,
    branchName: u.branch?.name ?? null,
    timeZone,
    prefs: (u.prefs as Record<string, unknown>) ?? {},
    sessionId,
  };
}

async function readToken(): Promise<string | null> {
  const h = await headers();
  const auth = h.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  const c = await cookies();
  return c.get(SESSION_COOKIE)?.value ?? null;
}

export async function getUserByToken(token: string): Promise<CurrentUser | null> {
  const th = hashToken(token);
  const hit = sessionCache.get(th);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.user;

  const s = await db.session.findUnique({
    where: { tokenHash: th },
    include: { user: { include: { roles: { orderBy: { name: "asc" } }, branch: true } } },
  });
  if (!s || !s.user.active) return null;
  // Before, only the cookie ended. A copied login (or one in an app) worked for ever.
  if (Date.now() - s.createdAt.getTime() > SESSION_DAYS * 864e5) {
    await db.session.delete({ where: { id: s.id } }).catch(() => {});
    return null;
  }
  const settings = await getSettings();
  const idleMs = settings.idleLogoutMinutes * 60_000;
  if (idleMs > 0 && Date.now() - s.lastSeenAt.getTime() > idleMs) {
    await db.session.delete({ where: { id: s.id } }).catch(() => {});
    return null;
  }
  // A check from a hidden browser tab is not the worker doing something (see backgroundFetcher).
  const background = (await headers()).get("x-background") === "1";
  if (!background && Date.now() - s.lastSeenAt.getTime() > 30_000) {
    await db.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  const user = toCurrentUser(s.user, settings.pharmacy.timeZone, s.id);
  // Take out the copies that are too old to use. Before, each login stayed in the memory until a restart.
  if (sessionCache.size >= 200)
    for (const [k, v] of sessionCache) if (Date.now() - v.at >= CACHE_MS) sessionCache.delete(k);
  sessionCache.set(th, { at: Date.now(), user });
  return user;
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = await readToken();
  if (!token) return null;
  return getUserByToken(token);
}

export function can(user: CurrentUser | null, perm: string) {
  if (!user) return false;
  return user.isSuperAdmin || user.permissions.includes(perm);
}

/** Limit a database search to the branches this person may see. */
export function branchScope(user: CurrentUser, field = "branchId"): Record<string, unknown> {
  if (user.allBranches) return {};
  return { [field]: user.branchId ?? "__none__" };
}

export function canSeeBranch(user: CurrentUser, branchId: string | null | undefined) {
  return user.allBranches || (!!branchId && branchId === user.branchId);
}
