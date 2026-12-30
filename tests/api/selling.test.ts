// Selling, on the running app: computers, shifts, sales, stock, discounts, and two cashiers at the same moment.
import { randomUUID } from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { saleMoney } from "../../src/lib/sale";
import { sealBox } from "../../src/modules/sales/box";
import { discountOf, startOf } from "../../src/modules/sales/rules";
import { priceTooFine } from "../../src/modules/settings/money-change";
import { BASE, branch, call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const PIN = "2580";
const tag = `S${Date.now()}`;
type Reg = { id: string; letter: string; secret: string; n: number };
let owner = "",
  manager = "",
  cashier = "",
  pharmacist = "",
  stock = "",
  otherCashier = "",
  main = "",
  reg: Reg,
  shift = "";
const ids: Record<string, string> = {};
beforeAll(async () => {
  [owner, manager, cashier, pharmacist, stock, otherCashier] = await Promise.all(
    [PHONES.owner, PHONES.manager, PHONES.cashier, PHONES.pharmacist, PHONES.stock, PHONES.otherCashier].map((p) =>
      login(p),
    ),
  );
  main = (await branch("Main Street")).id;
  for (const [token, name] of [
    [owner, "owner"],
    [manager, "manager"],
    [cashier, "cashier"],
    [pharmacist, "pharmacist"],
    [otherCashier, "other"],
  ])
    ids[token] = ids[name] = (await call(token, "GET", "/auth/me")).data.user.id;
  reg = await register();
  shift = await open(reg);
});

async function register(token = cashier): Promise<Reg> {
  const r = await call(token, "POST", "/sell/register", { name: tag });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return { id: r.data.register.id, letter: r.data.register.letter, secret: r.data.secret, n: 0 };
}
const head = (r: Reg) => ({ "x-register": r.id, "x-register-secret": r.secret });
const send = (r: Reg, type: string, data: object, token = cashier) =>
  call(token, "POST", "/sell/event", { type, data }, head(r));
const start = async (r: Reg, token = cashier) =>
  (await call(token, "GET", "/sell/start", undefined, head(r))).data.start;
const now = () => new Date().toISOString();
async function open(r: Reg, openCash = 100, token = cashier) {
  const id = randomUUID();
  const res = await send(r, "open", { id, at: now(), worker: { id: ids[token], token: "" }, openCash }, token);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return id;
}

let n = 0;
/** A product with box (100), strip (22? no: 11) and pill (1.20), and stock. */
async function product(batches: { qty: number; expiry: string | null }[], more: object = {}) {
  const p = await call(owner, "POST", "/products", {
    name: `${tag} P${++n}`,
    units: [
      { name: "box", size: 100, price: 100 },
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
    ...more,
  });
  expect(p.status, JSON.stringify(p.data)).toBe(200);
  const id = p.data.product.id as string;
  if (batches.length) {
    const r = await call(manager, "POST", "/deliveries", {
      kind: "START",
      lines: batches.map((b, i) => ({
        productId: id,
        unitSize: 1,
        qty: b.qty,
        cost: 0.6,
        batchNo: `B${i}`,
        expiry: b.expiry,
        noExpiry: !b.expiry,
      })),
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
  }
  return id;
}
const GOOD = "2099-01-31";
type L = { productId: string; unitSize: number; qty: number; price?: number; [k: string]: unknown };
const PRICE: Record<number, number> = { 100: 100, 10: 11, 1: 1.2 };
const UNIT: Record<number, string> = { 100: "box", 10: "strip", 1: "pill" };
function sale(r: Reg, lines: L[], more: Record<string, unknown> = {}) {
  const full = lines.map((l) => ({
    price: PRICE[l.unitSize],
    taxPercent: 15,
    name: "x",
    unitName: UNIT[l.unitSize],
    ...l,
  }));
  const m = saleMoney(full, (more.discount as number) ?? 0, true, 2);
  return {
    id: randomUUID(),
    number: `${r.letter}-${String(++r.n).padStart(6, "0")}`,
    shiftId: shift,
    at: now(),
    worker: { id: ids[cashier], token: "" },
    lines: full,
    tax: { name: "VAT", inside: true },
    total: m.total,
    payments: [{ kind: "CASH", amount: m.total, given: m.total }],
    ...more,
  };
}
const sell = async (lines: L[], more: Record<string, unknown> = {}) => {
  const data = sale(reg, lines, more);
  return { data, res: await send(reg, "sale", data) };
};
const left = async (productId: string) =>
  (await testDb.batch.findMany({ where: { productId, branchId: main }, orderBy: { batchNo: "asc" } })).map(
    (b) => b.qty,
  );
const saved = (id: string) =>
  testDb.sale.findUnique({ where: { id }, include: { lines: { include: { batches: true } }, payments: true } });

describe("computers", () => {
  it("each computer has its own letter and secret; a wrong secret does nothing", async () => {
    const other = await register();
    expect(other.letter).not.toBe(reg.letter);
    const bad = { ...reg, secret: other.secret };
    expect(await start(bad)).toBeNull();
    expect((await call(cashier, "GET", "/sell/catalog", undefined, head(bad))).status).toBe(403);
    expect(
      (await send(bad, "open", { id: randomUUID(), at: now(), worker: { id: ids[cashier], token: "" }, openCash: 0 }))
        .status,
    ).toBe(403);
  });
  it("only people who may sell", async () => {
    expect((await call(stock, "POST", "/sell/register", {})).status).toBe(403);
    expect((await call(stock, "GET", "/sell/start", undefined, head(reg))).status).toBe(403);
    expect((await call(null, "GET", "/sell/start", undefined, head(reg))).status).toBe(401);
    // The owner must pick a branch, and can.
    expect((await call(owner, "POST", "/sell/register", {})).status).toBe(400);
  });
  it("five computers at the same moment get five letters", async () => {
    const all = await Promise.all(Array.from({ length: 5 }, () => register()));
    expect(new Set(all.map((r) => r.letter)).size).toBe(5);
  });
});

describe("the products of the counter", () => {
  it("have prices and batches, never the buying price; later only what changed", async () => {
    const p = await product([{ qty: 40, expiry: GOOD }]);
    const all = (await call(cashier, "GET", "/sell/catalog", undefined, head(reg))).data;
    expect(all.all).toBe(true);
    const mine = all.products.find((x: { id: string }) => x.id === p);
    expect(mine).toMatchObject({ tax: null, paper: false, batches: [{ no: "B0", expiry: GOOD, qty: 40 }] });
    expect(mine.units.map((u: { price: number }) => u.price)).toEqual([100, 11, 1.2]);
    expect(JSON.stringify(all)).not.toMatch(/cost/i);
    const since = new Date(Date.now() - 1).toISOString();
    await new Promise((r) => setTimeout(r, 5));
    const changed = async () =>
      (await call(cashier, "GET", `/sell/catalog?since=${encodeURIComponent(since)}`, undefined, head(reg))).data;
    expect((await changed()).products).toEqual([]);
    await sell([{ productId: p, unitSize: 1, qty: 3 }]);
    expect((await changed()).products.map((x: { batches: { qty: number }[] }) => x.batches[0].qty)).toEqual([37]);
    await call(owner, "PATCH", `/products/${p}`, { active: false });
    expect((await changed()).gone).toEqual([p]);
  });
});

describe("a sale", () => {
  it("the example of the plan: 345 pills, sell 2 strips and 4 pills", async () => {
    const p = await product([{ qty: 345, expiry: GOOD }]);
    const { data, res } = await sell([
      { productId: p, unitSize: 10, qty: 2 },
      { productId: p, unitSize: 1, qty: 4 },
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.products[0].batches[0].qty).toBe(321);
    expect(await left(p)).toEqual([321]);
    const s = (await saved(data.id))!;
    expect([s.total, s.tax, s.subtotal, s.cost].map(Number)).toEqual([26.8, 3.5, 26.8, 14.4]);
    expect(s).toMatchObject({ status: "DONE", offline: false, problem: "", currency: "KES", taxName: "VAT" });
    const moves = await testDb.stockMove.findMany({ where: { refId: s.id }, orderBy: { id: "asc" } });
    expect(moves.map((m) => [m.kind, m.qty, m.after])).toEqual([
      ["SALE", -20, 325],
      ["SALE", -4, 321],
    ]);
  });
  it("sent two times, also at the same moment, is saved one time", async () => {
    const p = await product([{ qty: 100, expiry: GOOD }]);
    const data = sale(reg, [{ productId: p, unitSize: 1, qty: 5 }]);
    const all = await Promise.all(Array.from({ length: 6 }, () => send(reg, "sale", data)));
    expect(all.map((r) => r.status)).toEqual(Array(6).fill(200));
    // No answer came, so the computer marked it "offline" and sends it again: still the same sale.
    expect((await send(reg, "sale", { ...data, offline: true })).status).toBe(200);
    expect(await left(p)).toEqual([95]);
    // The same id with other data is refused.
    expect((await send(reg, "sale", sale(reg, [{ productId: p, unitSize: 1, qty: 9 }], { id: data.id }))).status).toBe(
      409,
    );
    expect(await left(p)).toEqual([95]);
  });
  it("two cashiers sell the last one at the same moment: only one can", async () => {
    const p = await product([{ qty: 1, expiry: GOOD }]);
    const reg2 = await register();
    const shift2 = await open(reg2);
    const l = [{ productId: p, unitSize: 1, qty: 1 }];
    const [a, b] = await Promise.all([
      send(reg, "sale", sale(reg, l)),
      send(reg2, "sale", sale(reg2, l, { shiftId: shift2 })),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((a.status === 409 ? a : b).data.error).toContain("There is not enough");
    expect(await left(p)).toEqual([0]);
  });
  it("twenty sales at the same moment from two computers: the count is right", async () => {
    const [p, q] = [await product([{ qty: 30, expiry: GOOD }]), await product([{ qty: 30, expiry: GOOD }])];
    const reg2 = await register();
    const shift2 = await open(reg2);
    const all = await Promise.all(
      Array.from({ length: 20 }, (_, i) => {
        const l = [p, q].map((productId) => ({ productId, unitSize: 1, qty: 2 }));
        if (i % 2) l.reverse(); // the other order must not block each other
        return i % 2 ? send(reg2, "sale", sale(reg2, l, { shiftId: shift2 })) : send(reg, "sale", sale(reg, l));
      }),
    );
    expect(all.filter((r) => r.status === 200)).toHaveLength(15);
    expect(await left(p)).toEqual([0]);
    expect(await left(q)).toEqual([0]);
  });
  it("sells first what expires first, or the batch that the worker picked", async () => {
    const p = await product([
      { qty: 10, expiry: "2098-01-31" },
      { qty: 10, expiry: "2097-01-31" },
      { qty: 10, expiry: "2001-01-31" },
    ]);
    await sell([{ productId: p, unitSize: 1, qty: 12 }]);
    expect(await left(p)).toEqual([8, 0, 10]);
    const pick = (await testDb.batch.findFirstOrThrow({ where: { productId: p, batchNo: "B0" } })).id;
    await sell([{ productId: p, unitSize: 1, qty: 3, batchId: pick }]);
    expect(await left(p)).toEqual([5, 0, 10]);
  });
  it("expired: only after the red warning, and it is in the history; the setting can block it", async () => {
    const p = await product([{ qty: 10, expiry: "2001-01-31" }]);
    const no = await sell([{ productId: p, unitSize: 1, qty: 1 }]);
    expect([no.res.status, no.res.data.error]).toEqual([409, expect.stringContaining("is expired")]);
    const yes = await sell([{ productId: p, unitSize: 1, qty: 1, expiredOk: true }]);
    expect(yes.res.status).toBe(200);
    expect((await saved(yes.data.id))!.lines[0].expired).toBe(true);
    expect(await testDb.activityLog.count({ where: { entityId: yes.data.id, action: "sale.expired" } })).toBe(1);
    await call(owner, "PATCH", "/settings", { blockExpired: true });
    try {
      const blocked = await sell([{ productId: p, unitSize: 1, qty: 1, expiredOk: true }]);
      expect([blocked.res.status, blocked.res.data.error]).toEqual([409, expect.stringContaining("cannot be sold")]);
    } finally {
      await call(owner, "PATCH", "/settings", { blockExpired: false });
    }
    expect(await left(p)).toEqual([9]);
  });
  it("wrong price, total, tax, unit, payments: nothing is saved", async () => {
    const p = await product([{ qty: 50, expiry: GOOD }]);
    const l = { productId: p, unitSize: 1, qty: 1 };
    const cash = (amount: number) => [{ kind: "CASH", amount, given: amount }];
    const bad: [string, object, L[]?][] = [
      ["price", {}, [{ ...l, price: 0.5 }]],
      ["total", { total: 1, payments: cash(1) }],
      ["tax", {}, [{ ...l, taxPercent: 0 }]],
      ["tax inside", { tax: { name: "VAT", inside: false } }],
      ["unit", {}, [{ ...l, unitSize: 7, price: 1 }]],
      ["payments", { payments: cash(1) }],
      ["no payment", { payments: [] }],
      ["place", { payments: [{ kind: "MOBILE", placeId: "nope", amount: 1.2, number: "1" }] }],
      ["payment number", { payments: [{ kind: "MOBILE", placeId: "demo-mobile", amount: 1.2 }] }],
      ["shift", { shiftId: randomUUID() }],
      ["half", {}, [{ ...l, qty: 0.5 }]],
      ["minus", {}, [{ ...l, qty: -1 }]],
      ["no lines", { total: 0, payments: [] }, []],
    ];
    for (const [what, more, lines] of bad) {
      const { data, res } = await sell(lines ?? [l], more as Record<string, unknown>);
      expect(res.status, `${what}: ${JSON.stringify(res.data)}`).toBeGreaterThanOrEqual(400);
      expect(res.status, what).toBeLessThan(500);
      expect(await saved(data.id), what).toBeNull();
    }
    expect(await left(p)).toEqual([50]);
  });
  it("cash and mobile money together, with change", async () => {
    const p = await product([{ qty: 200, expiry: GOOD }]);
    const { data, res } = await sell([{ productId: p, unitSize: 100, qty: 1 }], {
      payments: [
        { kind: "CASH", amount: 40, given: 50 },
        { kind: "MOBILE", placeId: "demo-mobile", amount: 60, number: "QX12" },
      ],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((await saved(data.id))!.payments.map((x) => [x.name, Number(x.amount), Number(x.given), x.number])).toEqual([
      ["Cash", 40, 50, ""],
      ["Demo Mobile Money", 60, 0, "QX12"],
    ]);
  });
  it("the server checks who sells", async () => {
    const p = await product([{ qty: 5, expiry: GOOD }]);
    const l = [{ productId: p, unitSize: 1, qty: 1 }];
    // In the name of another worker, without the token of that worker.
    expect((await send(reg, "sale", sale(reg, l), pharmacist)).status).toBe(403);
    expect((await send(reg, "sale", sale(reg, l), stock)).status).toBe(403);
    // A worker of another branch on this computer.
    const o = sale(reg, l, { worker: { id: ids.other, token: "" } });
    expect((await send(reg, "sale", o, otherCashier)).status).toBe(403);
    // With the token of the cashier (made when the cashier was logged in on this computer) it works.
    const token = (await start(reg)).worker.token;
    expect((await send(reg, "sale", sale(reg, l, { worker: { id: ids.cashier, token } }), pharmacist)).status).toBe(
      200,
    );
    expect(await left(p)).toEqual([4]);
  });
  it("cannot be deleted or changed in the database", async () => {
    const p = await product([{ qty: 5, expiry: GOOD }]);
    const { data } = await sell([{ productId: p, unitSize: 1, qty: 1 }]);
    await expect(testDb.sale.delete({ where: { id: data.id } })).rejects.toThrow();
    await expect(testDb.saleLine.updateMany({ where: { saleId: data.id }, data: { price: 0 } })).rejects.toThrow();
    await expect(testDb.salePayment.deleteMany({ where: { saleId: data.id } })).rejects.toThrow();
  });
  it("the kind of money cannot change any more", async () => {
    const { settings } = (await call(owner, "GET", "/settings")).data;
    const r = await call(owner, "PATCH", "/settings", { pharmacy: { ...settings.pharmacy, currency: "USD" } });
    expect(r.status).toBe(409);
    expect((await call(owner, "PATCH", "/settings", { pharmacy: settings.pharmacy })).status).toBe(200);
  });
  it("fewer numbers after the dot: only when all selling prices fit", async () => {
    await product([]); // a pill for 1.20
    expect(await priceTooFine(testDb, 0)).toMatch(/^\d+ prices have numbers after the dot, like [\d.]+ for .+ Please/);
    expect(await priceTooFine(testDb, 3)).toBeNull();
  });
  it("tax off: no tax in the sale", async () => {
    const p = await product([{ qty: 5, expiry: GOOD }]);
    const { settings } = (await call(owner, "GET", "/settings")).data;
    await call(owner, "PATCH", "/settings", { tax: { ...settings.tax, on: false } });
    try {
      const l = { productId: p, unitSize: 1, qty: 1 };
      expect((await sell([l])).res.status).toBe(409); // the page still counts 15%
      const { data, res } = await sell([{ ...l, taxPercent: 0 }]);
      expect(res.status).toBe(200);
      expect(Number((await saved(data.id))!.tax)).toBe(0);
    } finally {
      await call(owner, "PATCH", "/settings", { tax: settings.tax });
    }
  });
  it("tax on top of the price", async () => {
    const p = await product([{ qty: 345, expiry: GOOD }]);
    const { settings } = (await call(owner, "GET", "/settings")).data;
    await call(owner, "PATCH", "/settings", { tax: { ...settings.tax, inside: false } });
    try {
      const { data, res } = await sell(
        [
          { productId: p, unitSize: 10, qty: 2 },
          { productId: p, unitSize: 1, qty: 4 },
        ],
        { tax: { name: "VAT", inside: false }, total: 30.82, payments: [{ kind: "CASH", amount: 30.82, given: 50 }] },
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(Number((await saved(data.id))!.tax)).toBe(4.02);
    } finally {
      await call(owner, "PATCH", "/settings", { tax: settings.tax });
    }
  });
});

describe("discounts", () => {
  it("a cashier needs a manager with a PIN; the yes is only for this sale", async () => {
    const p = await product([{ qty: 500, expiry: GOOD }]);
    const l = [{ productId: p, unitSize: 100, qty: 1 }];
    const no = await sell(l, { discount: 10 });
    expect([no.res.status, no.res.data.error]).toEqual([403, "You cannot give a discount. Ask a manager."]);
    const approvers = (await start(reg)).approvers as { id: string; name: string }[];
    expect(approvers.map((a) => a.id)).toContain(ids.manager);
    expect(approvers.map((a) => a.id)).not.toContain(ids.cashier);

    const data = sale(reg, l, { discount: 10 });
    const ask = (more: object = {}) =>
      call(
        cashier,
        "POST",
        "/sell/approve",
        { saleId: data.id, approverId: ids.manager, pin: PIN, subtotal: 100, discount: 10, ...more },
        head(reg),
      );
    expect((await ask({ pin: "9999" })).status).toBe(403);
    expect((await ask({ approverId: ids.cashier })).status).toBe(403);
    expect((await ask({ discount: 30 })).data.error).toContain("20% discount at most");
    const { approval } = (await ask()).data;
    // Not for another sale, and not for a bigger discount.
    expect((await sell(l, { discount: 10, approval })).res.status).toBe(403);
    expect((await sell(l, { id: data.id, discount: 15, approval })).res.status).toBe(403);
    const ok = await send(reg, "sale", { ...data, approval });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    const s = (await saved(data.id))!;
    expect([Number(s.total), Number(s.discount), s.approvedId]).toEqual([90, 10, ids.manager]);
  });
  it("the PIN rests after 5 wrong tries, also when they come at the same moment", async () => {
    // An own manager for this test, so the test works again on the same app.
    const boss = await testDb.user.findUniqueOrThrow({ where: { phone: PHONES.manager } });
    const u = await testDb.user.create({
      data: {
        name: "Pin Manager",
        phone: `+2547${String(Date.now()).slice(-8)}`,
        passwordHash: boss.passwordHash,
        pinHash: boss.pinHash,
        branchId: main,
        roles: { connect: { key: "manager" } },
      },
    });
    const ask = (pin: string) =>
      call(
        cashier,
        "POST",
        "/sell/approve",
        { saleId: randomUUID(), approverId: u.id, pin, subtotal: 100, discount: 10 },
        head(reg),
      );
    const all = await Promise.all(Array.from({ length: 12 }, () => ask("9753")));
    expect(all.filter((r) => r.status === 403)).toHaveLength(5);
    expect(all.filter((r) => r.status === 429)).toHaveLength(7);
    expect((await ask(PIN)).status).toBe(429);
    await testDb.user.update({ where: { id: u.id }, data: { active: false } });
  });
  it("set the own PIN: with the password, and not an easy one", async () => {
    const set = (b: object) => call(pharmacist, "POST", "/auth/pin", b);
    expect((await set({ password: "demo1234", pin: "1234" })).status).toBe(400);
    expect((await set({ password: "wrong", pin: "7391" })).status).toBe(400);
    expect((await set({ password: "demo1234", pin: "7391" })).status).toBe(200);
    expect((await call(pharmacist, "GET", "/auth/pin")).data.hasPin).toBe(true);
    const log = await testDb.activityLog.findFirstOrThrow({ where: { action: "pin.set" }, orderBy: { at: "desc" } });
    expect(JSON.stringify(log, (_, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain("7391");
  });
});

describe("sales that were made without internet", () => {
  it("are always kept, also when the stock goes below zero; a manager reads why", async () => {
    const p = await product([{ qty: 3, expiry: GOOD }]);
    const { data, res } = await sell([{ productId: p, unitSize: 1, qty: 5 }], { offline: true });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await left(p)).toEqual([-2]);
    expect((await saved(data.id))!.problem).toContain("sold 2 pills more than there was");
  });
  it("of a product that was never in stock", async () => {
    const p = await product([]);
    const { data, res } = await sell([{ productId: p, unitSize: 1, qty: 5 }], { offline: true });
    expect(res.status).toBe(200);
    expect(await left(p)).toEqual([-5]);
    expect((await saved(data.id))!.lines[0].batches[0].qty).toBe(5);
  });
  it("with an old price: right when the price changed after the sale, else a manager looks", async () => {
    const p = await product([{ qty: 30, expiry: GOOD }]);
    const at = now();
    const strange = await sell([{ productId: p, unitSize: 1, qty: 1, price: 1 }], { offline: true });
    expect((await saved(strange.data.id))!.problem).toContain("sold for 1 KES, the price is 1.20 KES");
    await new Promise((r) => setTimeout(r, 5));
    const seen = (await call(owner, "GET", `/products/${p}`)).data.product;
    const r = await call(owner, "PUT", `/products/${p}`, {
      product: { ...seen, units: seen.units.map((u: { size: number }) => (u.size === 1 ? { ...u, price: 1.5 } : u)) },
      seen: seen.updatedAt,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    const fine = await sell([{ productId: p, unitSize: 1, qty: 1, price: 1.2 }], { offline: true, at });
    expect((await saved(fine.data.id))!.problem).toBe("");
    const wrong = await sell([{ productId: p, unitSize: 1, qty: 1, price: 1.3 }], { offline: true, at });
    expect((await saved(wrong.data.id))!.problem).toContain("sold for 1.30 KES");
  });
  it("with another tax: kept, and a manager looks", async () => {
    const p = await product([{ qty: 30, expiry: GOOD }]);
    const less = await sell([{ productId: p, unitSize: 1, qty: 1, taxPercent: 0 }], { offline: true });
    expect((await saved(less.data.id))!.problem).toContain("sold with 0% tax, the tax is 15%");
    const top = await sell([{ productId: p, unitSize: 1, qty: 1, taxPercent: 0 }], {
      offline: true,
      tax: { name: "VAT", inside: false },
    });
    expect((await saved(top.data.id))!.problem).toContain("counted on top of the prices");
    const right = await sell([{ productId: p, unitSize: 1, qty: 1 }], { offline: true });
    expect((await saved(right.data.id))!.problem).toBe("");
  });
  it("with a discount over the limit, and with a used receipt number", async () => {
    const p = await product([{ qty: 300, expiry: GOOD }]);
    const l = [{ productId: p, unitSize: 100, qty: 1 }];
    const a = await sell(l, { offline: true, discount: 50 });
    expect((await saved(a.data.id))!.problem).toContain("is more than");
    const b = await sell(l, { offline: true, number: a.data.number });
    expect((await saved(b.data.id))!.number).toBe(`${a.data.number}-2`);
    expect((await sell(l, { number: a.data.number })).res.status).toBe(409);
  });
});

describe("shifts", () => {
  it("count the cash: 100 at the start, 100 sold in cash, 98 counted = 2 too little", async () => {
    const r = await register();
    const id = await open(r);
    const p = await product([{ qty: 500, expiry: GOOD }]);
    const l = [{ productId: p, unitSize: 100, qty: 1 }];
    const worker = { id: ids.cashier, token: "" };
    await send(r, "sale", sale(r, l, { shiftId: id }));
    await send(
      r,
      "sale",
      sale(r, l, { shiftId: id, payments: [{ kind: "BANK", placeId: "demo-bank", amount: 100, number: "7" }] }),
    );
    // A second open shift on the same computer is not possible.
    expect((await send(r, "open", { id: randomUUID(), at: now(), worker, openCash: 1 })).status).toBe(409);
    expect((await start(r)).shift.id).toBe(id);
    const close = { id, at: now(), worker, countedCash: 198 };
    const done = await send(r, "close", close);
    expect(done.data.shift).toMatchObject({ closed: true, expected: 200, counted: 198, difference: -2 });
    expect((await send(r, "close", { ...close, countedCash: 5 })).data.shift.counted).toBe(198); // sent two times
    // Closed: no new sales. A sale from before that comes late counts, and the difference is right again.
    expect((await send(r, "sale", sale(r, l, { shiftId: id }))).status).toBe(409);
    await send(r, "sale", sale(r, l, { shiftId: id, offline: true }));
    const s = await testDb.shift.findUniqueOrThrow({ where: { id } });
    expect([Number(s.expectedCash), Number(s.difference)]).toEqual([300, -102]);
    expect((await start(r)).shift).toBeNull();
  });
  it("late sales of a closed shift, all at the same moment: none fails, and the cash is right", async () => {
    const r = await register();
    const id = await open(r, 0);
    const list = await Promise.all(Array.from({ length: 6 }, () => product([{ qty: 100, expiry: GOOD }])));
    const end = { id, at: now(), worker: { id: ids[cashier], token: "" }, countedCash: 0, note: "" };
    expect((await send(r, "close", end)).status).toBe(200);
    // Other products in each sale, so they do not wait for each other at the stock.
    for (let round = 1; round <= 5; round++) {
      const all = await Promise.all(
        list.map((p) =>
          send(r, "sale", sale(r, [{ productId: p, unitSize: 10, qty: 1 }], { shiftId: id, offline: true })),
        ),
      );
      expect(all.map((x) => x.status)).toEqual(list.map(() => 200));
      const s = await testDb.shift.findUniqueOrThrow({ where: { id } });
      expect(Number(s.expectedCash)).toBe(round * list.length * 11);
    }
  });
});

describe("the lists", () => {
  it("a cashier sees only the own sales and shifts, and never the buying price", async () => {
    const p = await product([{ qty: 50, expiry: GOOD }]);
    const { data } = await sell([{ productId: p, unitSize: 10, qty: 1 }]);
    const one = (token: string) => call(token, "GET", `/sales/${data.id}`);
    expect((await one(cashier)).data.sale).toMatchObject({ total: 11, cost: null, lines: [{ cost: null }] });
    expect((await one(manager)).data.sale.cost).toBe(6);
    expect((await one(pharmacist)).status).toBe(200); // may see the sales of all workers
    expect((await one(otherCashier)).status).toBe(404); // another branch
    expect((await one(stock)).status).toBe(403);
    expect(JSON.stringify((await one(owner)).data)).not.toContain("bodyHash");
    const list = async (token: string) => (await call(token, "GET", "/sales?page=1&take=100")).data;
    const mine = (await list(cashier)).sales as { userName: string }[];
    expect(new Set(mine.map((s) => s.userName)).size).toBe(1);
    expect(JSON.stringify((await list(otherCashier)).sales)).not.toContain(data.number);
    expect((await call(manager, "GET", `/sales?page=1&q=${data.number}`)).data.sum).toBe(11);
    expect((await call(pharmacist, "GET", `/shifts/${shift}`)).status).toBe(403);
    // The cashier counts without knowing the right number.
    expect((await call(cashier, "GET", `/shifts/${shift}`)).data.shift.cash).toBeNull();
    expect((await call(manager, "GET", `/shifts/${shift}`)).data.shift.cash.open).toBe(100);
  });
  it("a manager looks at a problem, one time", async () => {
    const p = await product([]);
    const { data } = await sell([{ productId: p, unitSize: 1, qty: 1 }], { offline: true });
    const waiting = async () => (await call(manager, "GET", `/sales?page=1&only=problem&q=${data.number}`)).data.total;
    expect(await waiting()).toBe(1);
    expect((await call(cashier, "POST", `/sales/${data.id}/seen`)).status).toBe(403);
    expect((await call(manager, "POST", `/sales/${data.id}/seen`)).status).toBe(200);
    await call(manager, "POST", `/sales/${data.id}/seen`);
    expect(await waiting()).toBe(0);
    expect(await testDb.activityLog.count({ where: { entityId: data.id, action: "sale.seen" } })).toBe(1);
  });
  it("a computer that is turned off cannot sell, but what it sold before still arrives", async () => {
    const r = await register();
    const id = await open(r);
    const p = await product([{ qty: 50, expiry: GOOD }]);
    const l = [{ productId: p, unitSize: 1, qty: 1 }];
    expect((await call(manager, "PATCH", `/registers/${r.id}`, { active: false })).status).toBe(403);
    expect((await call(owner, "PATCH", `/registers/${r.id}`, { active: false })).status).toBe(200);
    expect(JSON.stringify((await call(owner, "GET", "/registers")).data)).not.toContain("secret");
    expect((await send(r, "sale", sale(r, l, { shiftId: id }))).status).toBe(403);
    expect((await send(r, "sale", sale(r, l, { shiftId: id, offline: true }))).status).toBe(200);
    // The manager closes the shift that stayed open.
    const close = (token: string) => call(token, "POST", `/shifts/${id}`, { countedCash: 101.2 });
    expect((await close(cashier)).status).toBe(403);
    expect((await close(manager)).data.shift).toMatchObject({ difference: 0, closedName: "Mark Manager" });
    expect((await close(manager)).status).toBe(409);
  });
});

it("a branch that is turned off cannot sell, but what it sold without internet still arrives", async () => {
  const made = await call(owner, "POST", "/branches", { name: `Closed ${tag}` });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const id = made.data.branch.id as string;
  const got = (await call(owner, "POST", "/sell/register", { name: "x", branchId: id })).data;
  const head = { "x-register": got.register.id, "x-register-secret": got.secret };
  const me = (await call(owner, "GET", "/auth/me")).data.user.id as string;
  const event = (type: string, data: object) =>
    call(owner, "POST", "/sell/event", { type, data: { at: now(), worker: { id: me, token: "" }, ...data } }, head);
  const box = randomUUID();
  expect((await event("open", { id: box, openCash: 0 })).status).toBe(200);
  const p = await product([]);
  await call(owner, "POST", "/deliveries", {
    kind: "START",
    branchId: id,
    lines: [{ productId: p, unitSize: 1, qty: 50, cost: 0.6, batchNo: "C", expiry: GOOD }],
  });
  const r = { letter: got.register.letter, n: 0 } as Reg;
  const one = (more: object = {}) => ({
    ...sale(r, [{ productId: p, unitSize: 1, qty: 1 }], { shiftId: box }),
    worker: { id: me, token: "" },
    ...more,
  });
  const ok = await event("sale", one());
  expect(ok.status, JSON.stringify(ok.data)).toBe(200);
  expect((await call(owner, "PATCH", `/branches/${id}`, { active: false })).status).toBe(200);
  const no = await event("sale", one());
  expect(no.status).toBe(403);
  expect(no.data.error).toContain("is turned off. Nobody can sell here.");
  const begin = (await call(owner, "GET", "/sell/start", undefined, head)).data.start;
  expect(begin.branchOpen).toBe(false);
  const late = await event("sale", one({ offline: true }));
  expect(late.status, JSON.stringify(late.data)).toBe(200);
  expect(late.data.sale.problem).toBe(true);
});

describe("things from a computer without internet", () => {
  const lock = async () => (await start(reg)).settings.lock as string;
  const problem = async (id: string) => (await saved(id))!.problem;
  it("the shelf was counted before the sale arrived: a manager reads that it must be counted again", async () => {
    const shelf = `${tag} late`;
    const p = await product(
      [
        { qty: 10, expiry: "2098-01-31" },
        { qty: 50, expiry: GOOD },
      ],
      { shelf },
    );
    const early = sale(reg, [{ productId: p, unitSize: 10, qty: 1 }], { offline: true });
    const count = (await call(manager, "POST", "/stock/counts", { shelf })).data.count;
    const lines = (await call(manager, "GET", `/stock/counts/${count.id}?page=1`)).data.lines;
    expect(lines).toHaveLength(2);
    // The customer took the 10 pills of the first batch. The worker sees that they are gone, and types only that.
    const gone = lines.find((l: object) => JSON.stringify(l).includes("2098-01-31"));
    const put = { lineId: gone.id, counted: 0 };
    expect((await call(manager, "PUT", `/stock/counts/${count.id}/lines`, put)).status).toBe(200);
    expect((await call(manager, "POST", `/stock/counts/${count.id}/decide`, { answer: "yes" })).status).toBe(200);
    expect((await send(reg, "sale", early)).status).toBe(200);
    // The sale took 10 of the second batch, so the system has 10 too few now.
    expect(await left(p)).toEqual([0, 40]);
    expect(await problem(early.id)).toContain("was counted after this sale, but before the sale arrived");
    // A sale after the counting is normal.
    const after = sale(reg, [{ productId: p, unitSize: 1, qty: 1 }], { offline: true });
    expect((await send(reg, "sale", after)).status).toBe(200);
    expect(await problem(after.id)).toBe("");
  });
  it("the PIN of a manager comes later, locked: a right one is a yes, a wrong one is a problem", async () => {
    const p = await product([{ qty: 100, expiry: GOOD }]);
    const key = await lock();
    const one = async (pin: string, forOther = false, offline = true) => {
      const d = sale(reg, [{ productId: p, unitSize: 10, qty: 1 }], { offline, discount: 1.65 });
      const what = discountOf(forOther ? randomUUID() : d.id, 11, 1.65);
      const res = await send(reg, "sale", {
        ...d,
        approval: { id: ids.manager, token: "", sealed: sealBox({ pin, what }, key) },
      });
      return { id: d.id, res };
    };
    const good = await one(PIN);
    expect(good.res.status, JSON.stringify(good.res.data)).toBe(200);
    expect(await problem(good.id)).toBe("");
    expect((await saved(good.id))!.approvedName).toBe("Mark Manager");
    const bad = await one("1379");
    expect(bad.res.status).toBe(200);
    expect(await problem(bad.id)).toContain("the PIN was wrong");
    // The locked PIN of one sale does not work for another one, and never for a live sale.
    expect(await problem((await one(PIN, true)).id)).toContain("the PIN was wrong");
    expect((await one(PIN, false, false)).res.status).toBe(403);
  });
  it("the page was opened in the name of a manager: the server checks the PIN of each sale", async () => {
    const p = await product([{ qty: 100, expiry: GOOD }]);
    const key = await lock();
    const { token } = (await start(reg, manager)).worker;
    const one = async (pin: string, offline: boolean) => {
      const d = sale(reg, [{ productId: p, unitSize: 1, qty: 1 }], { offline });
      const worker = { id: ids.manager, token, sealed: sealBox({ pin, what: startOf(d.id) }, key) };
      return { id: d.id, status: (await send(reg, "sale", { ...d, worker })).status };
    };
    const good = await one(PIN, true);
    expect([good.status, await problem(good.id), (await saved(good.id))!.userName]).toEqual([200, "", "Mark Manager"]);
    expect(await problem((await one("1379", true)).id)).toContain("wrong PIN");
    expect((await one("1379", false)).status).toBe(403);
    expect((await one(PIN, false)).status).toBe(200); // also makes the wrong tries go away
  });
  it("the PIN check is only for people without the right to say yes", async () => {
    expect((await start(reg, manager)).worker).toMatchObject({ pinCheck: null, hasPin: true });
    const all = JSON.stringify(await start(reg));
    expect(all).not.toMatch(/pinHash|passwordHash/);
  });

  const file = (token: string, text: string, from = 0) =>
    fetch(`${BASE}/api/v1/sell/import?from=${from}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: text,
    }).then(async (r) => ({ status: r.status, data: await r.json() }));
  it("a sales file: a manager adds it, two times is no problem, and the computer can still send it", async () => {
    const r = await register();
    const id = randomUUID();
    const p = await product([{ qty: 100, expiry: GOOD }]);
    const worker = { id: ids.cashier, token: (await start(r)).worker.token };
    const l = [{ productId: p, unitSize: 1, qty: 10 }];
    const sales = [sale(r, l, { shiftId: id, worker }), sale(r, l, { shiftId: id, worker })];
    const events = [
      { type: "open", data: { id, at: now(), worker, openCash: 50 } },
      ...sales.map((data) => ({ type: "sale", data })),
      { type: "sale", data: { id: "broken" } },
      { type: "close", data: { id, at: now(), worker, countedCash: 74, note: "" } },
    ];
    const key = await lock();
    const text = sealBox({ register: { id: r.id, secret: r.secret }, events }, key);
    expect((await file(cashier, text)).status).toBe(403);
    const first = await file(manager, text);
    expect(first.data).toMatchObject({ letter: r.letter, added: 2, known: 0, next: null });
    expect(first.data.errors).toEqual(["Number 4 in the file is damaged."]);
    expect(await left(p)).toEqual([80]);
    expect((await saved(sales[0].id))!).toMatchObject({ userName: "Carl Cashier", offline: true });
    const s = await testDb.shift.findUniqueOrThrow({ where: { id } });
    expect([Number(s.expectedCash), Number(s.difference)]).toEqual([74, 0]);
    expect((await file(manager, text)).data).toMatchObject({ added: 0, known: 2 });
    for (const data of sales) expect((await send(r, "sale", { ...data, offline: true })).status).toBe(200);
    expect(await left(p)).toEqual([80]);
  });
  it("a very big sales file arrives whole: 20 MB, many weeks without internet", async () => {
    const r = await register();
    const text = sealBox(
      { register: { id: r.id, secret: r.secret }, events: [{ type: "sale", data: {} }] },
      await lock(),
    );
    // Next cuts a request at 10 MB without a word. The empty places in front make the end of the file late.
    const res = await file(manager, " ".repeat(20_000_000) + text);
    expect(res.data).toMatchObject({ letter: r.letter, errors: ["Number 1 in the file is damaged."] });
    expect((await file(manager, " ".repeat(31_600_000) + text)).status).toBe(413);
  });
  it("strange files are refused", async () => {
    expect((await file(manager, "hello")).status).toBe(400);
    const bad = sealBox({ register: { id: reg.id, secret: "x" }, events: [] }, await lock());
    expect((await file(manager, bad)).status).toBe(400);
  });
});
