// Helpers for the API tests. They talk to a REAL running test app (see scripts/test-server.sh).
// Each test makes its own items, so tests do not depend on each other.
import { randomInt } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { totpCode, TOTP_PERIOD_MS } from "../../src/lib/totp";
import { testDb } from "./db";
import type { ApiData } from "@/lib/api-types";
import type { GET as BranchesGet } from "@/app/api/v1/branches/route";
import type { GET as RolesGet } from "@/app/api/v1/roles/route";

export const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3100";
export const PASSWORD = "demo1234";

// Demo accounts (prisma/seed-demo.ts)
export const PHONES = {
  superAdmin: "+254700000000",
  owner: "+254700000001",
  // Branch "Main Street"
  manager: "+254700000002",
  pharmacist: "+254700000003",
  cashier: "+254700000004",
  stock: "+254700000005",
  accountant: "+254700000006", // all branches
  // Branch "Garden Road"
  otherManager: "+254700000012",
  otherCashier: "+254700000014",
  twoRoles: "+254700000015", // cashier and stock worker
};

/**
 * The answer of one API call. Tests read many different answers, also error answers, so by default
 * `data` is not checked. To have it checked, give the answer type: call<ApiData<typeof GET>>(...).
 */
// any-ok: the one place where test answers are not checked (see above).
export type Res<T = any> = { status: number; data: T };

// any-ok: same as Res above.
export async function call<T = any>(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Res<T>> {
  const res = await fetch(BASE + (path.startsWith("/api") ? path : `/api/v1${path}`), {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data: data as T };
}

// Owner and super admin need an authenticator code. scripts/test-server.sh gives them this
// secret in the TEST database, so the tests can make the codes like the phone app does.
export const TEST_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

// A code can be used only once, so the tests remember the last time step used per person
// (in a file, because each test file runs on its own) and wait for a new code when needed.
const STEPS_FILE = join(tmpdir(), "pharmacyms-test-totp-steps.json");
export async function freshCode(phone: string, secret = TEST_TOTP_SECRET) {
  const used: Record<string, number> = existsSync(STEPS_FILE) ? JSON.parse(readFileSync(STEPS_FILE, "utf8")) : {};
  const key = `${phone}:${secret}`;
  while (Math.floor(Date.now() / TOTP_PERIOD_MS) <= (used[key] ?? 0)) await sleep(500);
  used[key] = Math.floor(Date.now() / TOTP_PERIOD_MS);
  writeFileSync(STEPS_FILE, JSON.stringify(used));
  return totpCode(secret);
}

/**
 * A code at once, for tests that only need to be logged in. It clears the "last code used" of this person in the TEST
 * database. Before, every login of the owner waited up to 30 seconds for a new code: most of the test time.
 * Tests about the code itself use freshCode, which keeps the real rule (a code works one time).
 */
export async function quickCode(phone: string) {
  await testDb.user.updateMany({ where: { phone }, data: { totpLastStep: 0 } });
  const used: Record<string, number> = existsSync(STEPS_FILE) ? JSON.parse(readFileSync(STEPS_FILE, "utf8")) : {};
  // freshCode must know that this code is used.
  used[`${phone}:${TEST_TOTP_SECRET}`] = Math.floor(Date.now() / TOTP_PERIOD_MS);
  writeFileSync(STEPS_FILE, JSON.stringify(used));
  return totpCode(TEST_TOTP_SECRET);
}

/** Password step, then the code step when the server asks for it. Returns the last answer. */
export async function loginWithCode(
  phone: string,
  password = PASSWORD,
  secret = TEST_TOTP_SECRET,
  headers: Record<string, string> = {},
) {
  const r = await call(null, "POST", "/auth/login", { phone, password }, headers);
  if (r.status !== 200 || r.data.step !== "code") return r;
  return call(
    null,
    "POST",
    "/auth/login/code",
    { ticket: r.data.ticket, code: await freshCode(phone, secret) },
    headers,
  );
}

// Tokens are kept in a file too, so owner and super admin log in once per test run.
const TOKENS_FILE = join(tmpdir(), "pharmacyms-test-tokens.json");
const tokens = new Map<string, string>(
  existsSync(TOKENS_FILE) ? Object.entries(JSON.parse(readFileSync(TOKENS_FILE, "utf8"))) : [],
);
const checked = new Set<string>(); // tokens already checked in this test file
/** Log in and keep the token. */
export async function login(phone: string, password = PASSWORD): Promise<string> {
  const key = `${BASE}|${phone}:${password}`;
  const old = tokens.get(key);
  if (old && checked.has(key)) return old;
  if (old && (await call(old, "GET", "/auth/me")).status === 200) {
    checked.add(key);
    return old;
  }
  const r = await loginWithCode(phone, password);
  if (r.status !== 200 || !r.data.token)
    throw new Error(`Login failed for ${phone}: ${r.status} ${JSON.stringify(r.data)}`);
  tokens.set(key, r.data.token);
  checked.add(key);
  writeFileSync(TOKENS_FILE, JSON.stringify(Object.fromEntries(tokens)));
  return r.data.token;
}

export async function branch(name: "Main Street" | "Garden Road") {
  const t = await login(PHONES.owner);
  return (await call<ApiData<typeof BranchesGet>>(t, "GET", "/branches")).data.branches.find((b) => b.name === name)!;
}
export async function role(key: string) {
  const t = await login(PHONES.superAdmin);
  return (await call<ApiData<typeof RolesGet>>(t, "GET", "/roles")).data.roles.find((r) => r.key === key)!;
}

/** A phone that no demo account has. */
export const randomPhone = () => `+2547${randomInt(10_000_000, 99_999_999)}`;

/** A new worker, made by the super admin. */
export async function newWorker(roles: string[], branchName: "Main Street" | "Garden Road" | null = "Main Street") {
  const phone = randomPhone();
  const r = await call(await login(PHONES.superAdmin), "POST", "/users", {
    name: "Test Worker",
    phone,
    password: "right-pass-1",
    roleIds: await Promise.all(roles.map(async (k) => (await role(k)).id)),
    branchId: branchName && (await branch(branchName)).id,
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
  return { id: r.data.user.id as string, phone, password: "right-pass-1" };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
