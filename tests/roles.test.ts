// The ready-made roles, and a worker with more than one role.
import { describe, expect, it } from "vitest";
import { canGiveAll, mergeRoles, needsTwoStepRole, PERMISSION_GROUPS, READY_ROLES } from "@/lib/permissions";

const role = (key: string) => READY_ROLES.find((r) => r.key === key)!;
const may = (key: string, perm: string) => role(key).permissions.includes(perm);

describe("ready-made roles", () => {
  it("are the 7 roles of the pharmacy", () => {
    expect(READY_ROLES.map((r) => r.key)).toEqual([
      "super_admin",
      "owner",
      "manager",
      "pharmacist",
      "cashier",
      "stock_worker",
      "accountant",
    ]);
  });
  it("use only rights that exist", () => {
    const all = PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => p.key));
    expect(new Set(all).size).toBe(all.length);
    for (const r of READY_ROLES) for (const p of r.permissions) expect(all, `${r.key}: ${p}`).toContain(p);
  });
  it("buying prices and profit are only for the roles with the right", () => {
    expect(["owner", "manager", "accountant"].every((k) => may(k, "costs.view"))).toBe(true);
    expect(["cashier", "pharmacist"].some((k) => may(k, "costs.view"))).toBe(false);
  });
  it("a cashier sells, and can not change stock, prices or workers", () => {
    expect(may("cashier", "sales.sell")).toBe(true);
    for (const p of [
      "prices.manage",
      "stock.remove",
      "stock.receive",
      "users.manage",
      "sales.cancel",
      "approvals.give",
    ])
      expect(may("cashier", p), p).toBe(false);
  });
  it("discount limits: cashier 0, pharmacist 5, manager 20", () => {
    expect(["cashier", "pharmacist", "manager"].map((k) => role(k).maxDiscount)).toEqual([0, 5, 20]);
  });
});

describe("a worker with 2 roles", () => {
  const two = mergeRoles([role("cashier"), role("stock_worker")]);
  it("has the rights of both, and the biggest discount", () => {
    expect(two.permissions).toEqual(expect.arrayContaining(["sales.sell", "stock.receive"]));
    expect(new Set(two.permissions).size).toBe(two.permissions.length);
    expect(mergeRoles([role("cashier"), role("pharmacist")]).maxDiscount).toBe(5);
  });
  it("sees all branches when one of the roles does, and then needs the 2-step login", () => {
    expect(two.allBranches).toBe(false);
    expect(needsTwoStepRole(two)).toBe(false);
    expect(needsTwoStepRole(mergeRoles([role("cashier"), role("accountant")]))).toBe(true);
  });
  it("nobody can give a right that they do not have", () => {
    const manager = mergeRoles([role("manager")]);
    expect(canGiveAll(manager, role("owner").permissions)).toBe(false);
  });
});
