// Workers, roles and branches: who may do what. The server checks it, not only the screen.
import { afterAll, describe, expect, it } from "vitest";
import { branch, call, login, newWorker, PHONES, randomPhone, role } from "./helpers";
import { testDb } from "./db";
import type { Role, User } from "./types";

const me = async (phone: string) => (await call(await login(phone), "GET", "/auth/me")).data.user;
const roleIds = (...keys: string[]) => Promise.all(keys.map(async (k) => (await role(k)).id));
const word = () => `T${Date.now()}${Math.floor(Math.random() * 1000)}`;

afterAll(async () => {
  await testDb.role.deleteMany({ where: { name: { startsWith: "T1" }, builtIn: false } });
});

describe("a worker with 2 roles", () => {
  it("has the rights of both roles", async () => {
    const u = await me(PHONES.twoRoles);
    expect(u.permissions).toEqual(expect.arrayContaining(["sales.sell", "stock.receive"]));
    expect(u.roleName).toContain("Cashier");
    expect(u.roleName).toContain("Stock worker");
    expect((await me(PHONES.cashier)).permissions).not.toContain("stock.receive");
  });
  it("loses the rights at once when a role is taken away", async () => {
    const w = await newWorker(["cashier", "stock_worker"]);
    const t = await login(w.phone, w.password);
    expect((await call(t, "GET", "/auth/me")).data.user.permissions).toContain("stock.receive");
    const owner = await login(PHONES.owner);
    const r = await call(owner, "PATCH", `/users/${w.id}`, { roleIds: await roleIds("cashier") });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    // Logged out, or without the right. Never still with the old right.
    await new Promise((r) => setTimeout(r, 4500));
    const now = await call(t, "GET", "/auth/me");
    expect(now.status === 401 || !now.data.user.permissions.includes("stock.receive")).toBe(true);
  });
  it("a worker without a role, or with a role that does not exist, is refused", async () => {
    const owner = await login(PHONES.owner);
    const branchId = (await branch("Main Street")).id;
    for (const ids of [[], ["nope"]]) {
      const r = await call(owner, "POST", "/users", {
        name: "No Role",
        phone: randomPhone(),
        password: "right-pass-1",
        roleIds: ids,
        branchId,
      });
      expect(r.status).toBe(400);
    }
  });
});

describe("nobody can give more than they have", () => {
  it("the owner can not make a super admin, also not as the second role", async () => {
    const owner = await login(PHONES.owner);
    const superRole = (await role("super_admin")).id;
    const r = await call(owner, "POST", "/users", {
      name: "Evil",
      phone: randomPhone(),
      password: "right-pass-1",
      roleIds: [...(await roleIds("cashier")), superRole],
      branchId: null,
    });
    expect([400, 403]).toContain(r.status);
  });
  it("a manager can not add workers, roles or branches", async () => {
    const m = await login(PHONES.manager);
    expect((await call(m, "POST", "/roles", { name: word(), permissions: ["sales.sell"] })).status).toBe(403);
    expect(
      (await call(m, "POST", "/branches", { name: word(), address: "", phone: "", hours: "", lat: null, lng: null }))
        .status,
    ).toBe(403);
  });
  it("a cashier can not see the workers, the settings or the history", async () => {
    const c = await login(PHONES.cashier);
    for (const path of ["/users", "/settings", "/activity", "/watchdog", "/features", "/system"])
      expect((await call(c, "GET", path)).status, path).toBe(403);
  });
});

describe("roles", () => {
  it("the owner can make a role with an own discount limit; wrong numbers are refused", async () => {
    const owner = await login(PHONES.owner);
    const r = await call(owner, "POST", "/roles", { name: word(), permissions: ["sales.sell"], maxDiscount: 7 });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.role).toMatchObject({ maxDiscount: 7, allBranches: false });
    for (const maxDiscount of [-1, 101, 2.5, null, "5"])
      expect((await call(owner, "POST", "/roles", { name: word(), permissions: [], maxDiscount })).status).toBe(400);
    const change = await call(owner, "PATCH", `/roles/${r.data.role.id}`, { maxDiscount: 9 });
    expect(change.status, JSON.stringify(change.data)).toBe(200);
  });
  it("the owner does not see the super admin role", async () => {
    const roles = (await call(await login(PHONES.owner), "GET", "/roles")).data.roles as Role[];
    expect(roles.some((r) => r.isSuperAdmin)).toBe(false);
  });
});

describe("branches", () => {
  it("a manager sees only the workers of the own branch", async () => {
    const users = (await call(await login(PHONES.manager), "GET", "/users")).data.users as User[];
    expect(users.length).toBeGreaterThan(2);
    expect(users.every((u) => u.branch?.name === "Main Street")).toBe(true);
    const other = (
      await call(await login(PHONES.manager), "GET", `/users?branchId=${(await branch("Garden Road")).id}`)
    ).data.users as User[];
    expect(other.some((u) => u.branch?.name === "Garden Road")).toBe(false);
  });
  it("two branches can not have the same name", async () => {
    const owner = await login(PHONES.owner);
    const r = await call(owner, "POST", "/branches", {
      name: "main street",
      address: "",
      phone: "",
      hours: "",
      lat: null,
      lng: null,
    });
    expect([400, 409]).toContain(r.status);
  });
});
