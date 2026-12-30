// The setup page of a new pharmacy, and the settings of the country, the tax and the payments.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE, call, login, PHONES, randomPhone, role, sleep } from "./helpers";
import { testDb } from "./db";

const UGANDA = {
  setupDone: true,
  country: "UG",
  currency: "UGX",
  decimals: 0,
  timeZone: "Africa/Kampala",
  phoneCode: "+256",
  phoneLength: 9,
  phoneLengthMax: null,
};
const good = {
  branding: { name: "New Hill Pharmacy", brandColor: "#2563eb" },
  pharmacy: UGANDA,
  calendar: "dmy",
  tax: { on: true, name: "VAT", percent: 18, number: "T-1", inside: false },
  branch: { name: `First ${Date.now()}`, address: "Street 1", phone: "0700 1" },
};
const KEYS = ["branding", "pharmacy", "tax", "calendar", "payments", "returnDays"];
let before: { key: string; value: unknown }[] = [];
let owner = "";
const settings = async () => (await call(owner, "GET", "/settings")).data.settings;

beforeAll(async () => {
  owner = await login(PHONES.owner);
  before = await testDb.setting.findMany({ where: { key: { in: KEYS } } });
});
afterAll(async () => {
  await testDb.setting.deleteMany({ where: { key: { in: KEYS } } });
  await testDb.setting.createMany({ data: before as never });
  await testDb.branch.deleteMany({ where: { name: good.branch.name } });
  await sleep(5200); // the app keeps the settings for 5 seconds
});

describe("setup of a new pharmacy", () => {
  it("can not be done again after it is done", async () => {
    const r = await call(owner, "POST", "/setup", good);
    expect(r.status).toBe(409);
  });
  it("needs the right to change settings", async () => {
    for (const p of [PHONES.manager, PHONES.cashier])
      expect((await call(await login(p), "POST", "/setup", good)).status).toBe(403);
    expect((await call(null, "POST", "/setup", good)).status).toBe(401);
  });
  it("wrong values get a clear answer and nothing is saved", async () => {
    await testDb.setting.deleteMany({ where: { key: "pharmacy" } });
    await sleep(5200);
    const bad: [object, RegExp][] = [
      [{ ...good, branding: { ...good.branding, name: " " } }, /name/i],
      [{ ...good, pharmacy: { ...UGANDA, currency: "" } }, /money/i],
      [{ ...good, pharmacy: { ...UGANDA, timeZone: "Mars/One" } }, /time zone/i],
      [{ ...good, tax: { ...good.tax, percent: null } }, /percent|tax/i],
      [{ ...good, tax: { ...good.tax, percent: 101 } }, /percent|tax/i],
      [{ ...good, branch: { ...good.branch, name: "" } }, /branch/i],
    ];
    for (const [body, words] of bad) {
      const r = await call(owner, "POST", "/setup", body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.data.error).toMatch(words);
    }
    expect((await settings()).pharmacy.setupDone).toBe(false);
  });
  it("before the setup, the pages send the owner to the setup page", async () => {
    const r = await fetch(`${BASE}/`, { headers: { cookie: `pms_session=${owner}` }, redirect: "manual" });
    expect([303, 307].includes(r.status) ? r.headers.get("location") : await r.text()).toContain("/setup");
  });
  it("two people press Save at the same moment: one setup, one branch", async () => {
    const all = await Promise.all([1, 2].map(() => call(owner, "POST", "/setup", good)));
    expect(all.some((r) => r.status === 200)).toBe(true);
    expect(await testDb.branch.count({ where: { name: good.branch.name } })).toBe(1);
    const s = await settings();
    expect(s.pharmacy).toEqual(UGANDA);
    expect(s.branding.name).toBe("New Hill Pharmacy");
    expect(s.tax).toMatchObject({ on: true, percent: 18, inside: false });
    expect(s.calendar).toBe("dmy");
  });
  it("phones follow the new country", async () => {
    const roleIds = [(await role("cashier")).id];
    const add = (phone: string) =>
      call(owner, "POST", "/users", { name: "Uganda Test", phone, password: "right-pass-1", roleIds, branchId: null });
    const branchId = (await testDb.branch.findFirstOrThrow({ where: { name: good.branch.name } })).id;
    const r = await call(owner, "POST", "/users", {
      name: "Uganda Test",
      phone: "0772 123 456",
      password: "right-pass-1",
      roleIds,
      branchId,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.user.phone).toBe("+256772123456");
    await testDb.user.delete({ where: { id: r.data.user.id } });
    // A cashier needs a branch.
    expect((await add(randomPhone())).status).toBe(400);
  });
});

describe("settings", () => {
  it("payment names: two with the same name, or an empty one, are refused", async () => {
    const save = (payments: object) => call(owner, "PATCH", "/settings", { payments });
    const one = { id: "m1", name: "Quick Pay", on: true };
    expect((await save({ mobile: [one], bank: [] })).status).toBe(200);
    expect((await save({ mobile: [one, { id: "m2", name: "quick pay", on: true }], bank: [] })).status).toBe(400);
    expect((await save({ mobile: [{ ...one, name: " " }], bank: [] })).status).toBe(400);
    const now = (await settings()).payments.mobile;
    expect(now).toContainEqual(one);
    // A name that is missing was added by someone else while this page was open. It stays as it is.
    expect(now.find((p: { id: string }) => p.id === "demo-mobile")).toMatchObject({ on: true });
    // Both added the same name at the same moment: one of them must look again. No list with the name two times.
    const twice = await save({ mobile: [{ id: "m3", name: "Quick pay", on: true }], bank: [] });
    expect([twice.status, twice.data.error]).toEqual([
      409,
      "Someone else changed these names just now. Please open the page again.",
    ]);
    expect((await settings()).payments.mobile).toHaveLength(now.length);
  });
  it("numbers out of range are refused", async () => {
    for (const bad of [
      { returnDays: -1 },
      { returnDays: 1.5 },
      { returnDays: "" },
      { offlineDays: 0 },
      { expiryDays: [90, 60, 0] },
      { bigDiscount: 101 },
    ])
      expect((await call(owner, "PATCH", "/settings", bad)).status, JSON.stringify(bad)).toBe(400);
  });
  it("a cashier can not read or change the settings", async () => {
    const c = await login(PHONES.cashier);
    expect((await call(c, "GET", "/settings")).status).toBe(403);
    expect((await call(c, "PATCH", "/settings", { returnDays: 3 })).status).toBe(403);
  });
});
