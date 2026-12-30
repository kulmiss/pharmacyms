// Returns, cancelled sales and money out, on the running app: stock, money of the shift, rights, two people at once.
import { randomUUID } from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { moneyBack, saleMoney } from "../../src/lib/sale";
import { branch, call, login, newWorker, PHONES } from "./helpers";
import { testDb } from "./db";

const PIN = "2580";
let owner = "",
  manager = "",
  cashier = "",
  pharmacist = "",
  other = "",
  main = "",
  mobile = "";
const ids: Record<string, string> = {};
beforeAll(async () => {
  [owner, manager, cashier, pharmacist, other] = await Promise.all(
    [PHONES.owner, PHONES.manager, PHONES.cashier, PHONES.pharmacist, PHONES.otherCashier].map((p) => login(p)),
  );
  main = (await branch("Main Street")).id;
  for (const [t, n] of [
    [manager, "manager"],
    [cashier, "cashier"],
    [pharmacist, "pharmacist"],
  ])
    ids[n] = (await call(t, "GET", "/auth/me")).data.user.id;
  mobile = (await call(owner, "GET", "/settings")).data.settings.payments.mobile[0].id;
});

type Box = { id: string; head: Record<string, string>; letter: string; n: number };
const now = () => new Date().toISOString();
/** A new computer with an open shift and 100 in the cash box. */
async function box(): Promise<Box> {
  const r = (await call(cashier, "POST", "/sell/register", { name: "ret" })).data;
  const b = {
    id: randomUUID() as string,
    head: { "x-register": r.register.id, "x-register-secret": r.secret },
    letter: r.register.letter,
    n: 0,
  };
  const res = await call(
    cashier,
    "POST",
    "/sell/event",
    { type: "open", data: { id: b.id, at: now(), worker: { id: ids.cashier, token: "" }, openCash: 100 } },
    b.head,
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return b;
}
async function product(qty = 100, expiry = "2099-01-31") {
  const p = await call(owner, "POST", "/products", {
    name: `Returny ${randomUUID().slice(0, 8)}`,
    units: [
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
  });
  const id = p.data.product.id as string;
  const d = await call(manager, "POST", "/deliveries", {
    kind: "START",
    lines: [{ productId: id, unitSize: 1, qty, cost: 0.6, batchNo: "R1", expiry }],
  });
  expect(d.status, JSON.stringify(d.data)).toBe(200);
  return id;
}
type Pay = { kind: string; amount: number; given?: number; placeId?: string; number?: string };
async function sell(
  b: Box,
  productId: string,
  strips = 2,
  more: { discount?: number; pays?: Pay[]; at?: string } = {},
) {
  const lines = [{ productId, unitSize: 10, qty: strips, price: 11, taxPercent: 15, name: "x", unitName: "strip" }];
  const m = saleMoney(lines, more.discount ?? 0, true, 2);
  const id = randomUUID();
  const r = await call(
    cashier,
    "POST",
    "/sell/event",
    {
      type: "sale",
      data: {
        id,
        number: `${b.letter}-${String(++b.n).padStart(6, "0")}`,
        shiftId: b.id,
        at: more.at ?? now(),
        offline: !!more.at,
        worker: { id: ids.cashier, token: "" },
        lines,
        discount: more.discount ?? 0,
        tax: { name: "VAT", inside: true },
        total: m.total,
        payments: more.pays ?? [{ kind: "CASH", amount: m.total, given: m.total }],
      },
    },
    b.head,
  );
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return id;
}
const stock = async (productId: string) =>
  (await testDb.batch.aggregate({ where: { productId, branchId: main }, _sum: { qty: true } }))._sum.qty;
const cashIn = async (b: Box) => (await call(manager, "GET", `/shifts/${b.id}`)).data.shift.cash.expected;
const info = async (id: string, t = manager) => (await call(t, "GET", `/sales/${id}/return`)).data;
const back = async (id: string, b: Box, qty: number, more: object = {}, t = manager) => {
  const { lines } = await info(id);
  return call(t, "POST", `/sales/${id}/return`, {
    reason: "Wrong medicine",
    lines: [{ lineId: lines[0].id, qty }],
    shiftId: b.id,
    ...more,
  });
};

describe("returns", () => {
  it("5 pills of 2 strips come back: 5.50 from the cash box, and the pills wait", async () => {
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    expect([await stock(p), await cashIn(b)]).toEqual([80, 122]);
    expect((await back(id, b, 5)).status).toBe(200);
    expect([await stock(p), await cashIn(b)]).toEqual([80, 116.5]);
    const s = (await call(manager, "GET", `/sales/${id}`)).data.sale;
    expect(s.returns[0]).toMatchObject({ total: 5.5, tax: 0.72, lines: [{ baseQty: 5, state: "WAITING" }] });
    const line = s.returns[0].lines[0].id;
    // A cashier does not decide. The pharmacist puts it on sale again, one time.
    expect((await call(cashier, "POST", `/returns/${line}`, { state: "BACK" })).status).toBe(403);
    const both = await Promise.all([1, 2].map(() => call(pharmacist, "POST", `/returns/${line}`, { state: "BACK" })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stock(p)).toBe(85);
    // The rest: 15 pills = 16.50. Together 22, exactly what was paid.
    expect((await back(id, b, 16)).status).toBe(409);
    expect((await back(id, b, 15)).status).toBe(200);
    expect(await cashIn(b)).toBe(100);
    expect((await back(id, b, 1)).status).toBe(409);
  });
  it("a discount: only what was really paid goes back, the same way as it came", async () => {
    const [b, p] = [await box(), await product()];
    // 3 strips = 33, all paid with two ways.
    const id = await sell(b, p, 3, {
      pays: [
        { kind: "CASH", amount: 13, given: 20 },
        { kind: "MOBILE", placeId: mobile, amount: 20, number: `T${Date.now()}` },
      ],
    });
    expect((await back(id, b, 15)).status).toBe(200); // 16.50 = 13 cash + 3.50 mobile
    const r = await testDb.saleReturn.findFirstOrThrow({ where: { saleId: id } });
    expect(r.payments).toMatchObject([
      { kind: "CASH", amount: 13 },
      { kind: "MOBILE", amount: 3.5 },
    ]);
    expect(await cashIn(b)).toBe(100);
    const i = await info(id);
    expect(moneyBack(i.paid, i.back, 16.5, false, 2)).toMatchObject([{ kind: "MOBILE", amount: 16.5 }]);
    expect((await back(id, b, 15, { cash: true })).status).toBe(200);
    expect(await cashIn(b)).toBe(83.5);
  });
  it("the pharmacist needs the yes of a manager; a cashier may not do it", async () => {
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    expect((await call(cashier, "GET", `/sales/${id}/return`)).status).toBe(403);
    expect((await back(id, b, 1, {}, cashier)).status).toBe(403);
    expect((await back(id, b, 1, {}, pharmacist)).status).toBe(403);
    const yes = (pin: string, who = ids.manager) => back(id, b, 1, { approval: { id: who, pin } }, pharmacist);
    expect((await yes("1379")).status).toBe(403);
    expect((await yes(PIN, ids.cashier)).status).toBe(403);
    expect((await yes(PIN)).status).toBe(200);
    expect(await testDb.saleReturn.findFirst({ where: { saleId: id } })).toMatchObject({
      userId: ids.pharmacist,
      approvedName: "Mark Manager",
    });
    expect(await testDb.activityLog.count({ where: { entityId: id, action: "return.create" } })).toBe(1);
  });
  it("wrong things are refused", async () => {
    const [b, c, p] = [await box(), await box(), await product()];
    const id = await sell(b, p);
    expect((await back(id, b, 1, { reason: " " })).status).toBe(400);
    expect((await back(id, b, 0)).status).toBe(400);
    expect((await back(id, b, 1.5)).status).toBe(400);
    expect((await back(id, b, 1, { shiftId: null })).status).toBe(400);
    expect((await back(id, b, 1, { shiftId: randomUUID() })).status).toBe(400);
    expect((await call(other, "GET", `/sales/${id}/return`)).status).toBe(403);
    const close = await call(manager, "POST", `/shifts/${c.id}`, { countedCash: 100 });
    expect(close.status).toBe(200);
    expect((await back(id, b, 1, { shiftId: c.id })).status).toBe(409);
    const { lines } = await info(id);
    const twice = { lines: [1, 2].map(() => ({ lineId: lines[0].id, qty: 1 })) };
    expect((await back(id, b, 1, twice)).status).toBe(400);
    expect(await cashIn(b)).toBe(122);
  });
  it("a strip had 10 pills on the day of the sale, and has 5 now: the window asks for one kind of strips", async () => {
    const b = await box();
    const p = await product();
    const id = await sell(b, p, 2);
    const got = (await call(owner, "GET", `/products/${p}`)).data.product;
    const { units, updatedAt } = got as {
      units: { id: string; name: string; size: number; price: number }[];
      updatedAt: string;
    };
    const changed = await call(owner, "PUT", `/products/${p}`, {
      product: {
        name: got.name,
        units: units.map((u) => ({ id: u.id, name: u.name, price: u.price, size: u.name === "strip" ? 5 : 1 })),
      },
      seen: updatedAt,
    });
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
    expect((await info(id)).lines[0].units).toEqual([
      { name: "strip", size: 10 },
      { name: "pill", size: 1 },
    ]);
  });
  it("two workers take the same thing back at the same moment: only one can", async () => {
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    const all = await Promise.all([1, 2, 3].map(() => back(id, b, 20)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await cashIn(b)).toBe(100);
  });
  it("too many days after the sale", async () => {
    const [b, p] = [await box(), await product()];
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const [old, fine] = [await sell(b, p, 1, { at: ago(8) }), await sell(b, p, 1, { at: ago(7) })];
    expect((await info(old)).stop).toContain("7 days at most");
    expect((await back(old, b, 1)).status).toBe(409);
    expect((await back(fine, b, 1)).status).toBe(200);
  });
  it("an expired product does not go on sale again, but can be thrown away", async () => {
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    await back(id, b, 5);
    await testDb.batch.updateMany({ where: { productId: p }, data: { expiry: new Date("2020-01-31") } });
    const l = await testDb.saleReturnLine.findFirstOrThrow({ where: { productId: p } });
    expect((await call(pharmacist, "POST", `/returns/${l.id}`, { state: "BACK" })).status).toBe(409);
    expect((await call(pharmacist, "POST", `/returns/${l.id}`, { state: "GONE" })).status).toBe(200);
    expect(await stock(p)).toBe(80);
    const list = await call(pharmacist, "GET", `/returns?page=1&state=GONE`);
    expect(list.data.lines.map((x: { id: string }) => x.id)).toContain(l.id);
    expect((await call(cashier, "GET", "/returns?page=1")).status).toBe(403);
  });
  it("many returns of one worker give one alert", async () => {
    const w = await newWorker(["manager"]);
    const t = await login(w.phone, w.password);
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    for (let i = 0; i < 6; i++) expect((await back(id, b, 1, {}, t)).status).toBe(200);
    expect(await testDb.alert.count({ where: { type: "many_returns", key: { contains: w.id } } })).toBe(1);
  });
});

describe("cancelled sales", () => {
  const cancel = (id: string, more: object = {}, t = manager) =>
    call(t, "POST", `/sales/${id}/cancel`, { reason: "Typed two times", ...more });
  it("the products and the money go back, the sale stays with a reason and a name", async () => {
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    expect((await cancel(id, { reason: "" })).status).toBe(400);
    const all = await Promise.all([1, 2].map(() => cancel(id)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409]);
    expect([await stock(p), await cashIn(b)]).toEqual([100, 100]);
    const s = (await call(manager, "GET", `/sales/${id}`)).data.sale;
    expect(s).toMatchObject({ status: "CANCELLED", cancelledBy: "Mark Manager", cancelReason: "Typed two times" });
    expect((await back(id, b, 1)).status).toBe(409);
    expect(await testDb.alert.count({ where: { key: `cancel|${id}` } })).toBe(1);
    expect(
      (await testDb.stockMove.findMany({ where: { refId: id }, orderBy: { at: "asc" } })).map((m) => m.kind),
    ).toEqual(["SALE", "CANCEL"]);
  });
  it("a cashier needs the PIN of a manager, and only for own sales", async () => {
    const [b, p] = [await box(), await product()];
    const id = await sell(b, p);
    expect((await cancel(id, {}, cashier)).status).toBe(403);
    expect((await cancel(id, { approval: { id: ids.pharmacist, pin: PIN } }, cashier)).status).toBe(403);
    expect((await cancel(id, { approval: { id: ids.manager, pin: PIN } }, other)).status).toBe(404);
    expect((await call(cashier, "GET", `/sales/${id}`)).data.sale.cancellers.length).toBeGreaterThan(0);
    expect((await cancel(id, { approval: { id: ids.manager, pin: PIN } }, cashier)).status).toBe(200);
  });
  it("not after a return, and not after the shift is closed", async () => {
    const [b, p] = [await box(), await product()];
    const [x, y] = [await sell(b, p), await sell(b, p)];
    await back(x, b, 1);
    expect((await cancel(x)).status).toBe(409);
    await call(manager, "POST", `/shifts/${b.id}`, { countedCash: 142.9 });
    expect((await cancel(y)).data.error).toContain("shift of this sale is closed");
    expect(await stock(p)).toBe(60);
  });
  it("the shift closes while sales, returns and cancels come in: the money is always right", async () => {
    const [b, p] = [await box(), await product(1000)];
    const old = await Promise.all(Array.from({ length: 6 }, () => sell(b, p, 1)));
    await Promise.all([
      ...old.slice(0, 3).map((id) => cancel(id)),
      ...old.slice(3).map((id) => back(id, b, 5)),
      call(manager, "POST", `/shifts/${b.id}`, { countedCash: 100 }),
    ]);
    const s = await testDb.shift.findUniqueOrThrow({ where: { id: b.id }, include: { sales: true, returns: true } });
    const sold = s.sales.filter((x) => x.status === "DONE").reduce((n, x) => n + Number(x.total), 0);
    const gone = s.returns.reduce((n, x) => n + Number(x.total), 0);
    expect(Number(s.expectedCash)).toBeCloseTo(100 + sold - gone, 2);
  });
});

describe("money out", () => {
  const add = (more: object, t = manager) =>
    call(t, "POST", "/money-out", { amount: 7.5, reason: "Tea and sugar", ...more });
  it("comes out of the cash box; a wrong line is taken back, also after the shift is closed", async () => {
    const b = await box();
    const r = await add({ shiftId: b.id });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect((await add({ shiftId: b.id, kind: "BANK", amount: 50, reason: "To the bank" })).status).toBe(200);
    expect(await cashIn(b)).toBe(42.5);
    await call(manager, "POST", `/shifts/${b.id}`, { countedCash: 50 });
    expect(Number((await testDb.shift.findUniqueOrThrow({ where: { id: b.id } })).difference)).toBe(7.5);
    const del = (why: string) => call(manager, "DELETE", `/money-out/${r.data.id}`, { why });
    expect((await del("")).status).toBe(400);
    expect((await Promise.all([del("Not paid"), del("Not paid")])).map((x) => x.status).sort()).toEqual([200, 409]);
    expect(Number((await testDb.shift.findUniqueOrThrow({ where: { id: b.id } })).difference)).toBe(0);
    expect(await testDb.moneyOut.count({ where: { id: r.data.id } })).toBe(1); // never deleted
  });
  it("rights, and wrong numbers", async () => {
    expect((await add({}, cashier)).status).toBe(403);
    expect((await call(cashier, "GET", "/money-out?page=1")).status).toBe(403);
    for (const amount of [0, -5, 1.234, "x"]) expect((await add({ amount })).status, String(amount)).toBe(400);
    expect((await add({ reason: "" })).status).toBe(400);
    expect((await add({ shiftId: null })).status).toBe(200); // from the safe
    const garden = await branch("Garden Road");
    const r = await call(owner, "POST", "/money-out", { amount: 1, reason: "Garden tea", branchId: garden.id });
    expect((await call(manager, "DELETE", `/money-out/${r.data.id}`, { why: "Not mine" })).status).toBe(404);
  });
  it("cash for a supplier from the cash box", async () => {
    const b = await box();
    const s = await call(owner, "POST", "/suppliers", { name: `Cash supplier ${Date.now()}` });
    const pay = await call(owner, "POST", `/suppliers/${s.data.supplier.id}/payments`, {
      amount: 30,
      kind: "CASH",
      more: true,
      shiftId: b.id,
    });
    expect(pay.status, JSON.stringify(pay.data)).toBe(200);
    expect(await cashIn(b)).toBe(70);
    await call(owner, "POST", `/supplier-payments/${pay.data.payment.id}/remove`, { reason: "Not paid" });
    expect(await cashIn(b)).toBe(100);
  });
});

it("alerts: a cash difference and a big discount", async () => {
  const [b, p] = [await box(), await product()];
  // 10 off 22 = 45%. Sold without internet, so it is always kept.
  const id = await sell(b, p, 2, { discount: 10, at: now() });
  const big = await testDb.alert.findFirstOrThrow({ where: { key: `discount|${id}` } });
  expect(big.title).toBe("Big discount: 45% (10 KES)");
  await call(manager, "POST", `/shifts/${b.id}`, { countedCash: 110 });
  const a = await testDb.alert.findFirstOrThrow({ where: { key: `shift|${b.id}` } });
  expect(a.title).toBe("Cash difference: 2 KES too little");
  const seen = async (t: string) => JSON.stringify((await call(t, "GET", "/alerts")).data).includes(b.id);
  expect([await seen(manager), await seen(cashier)]).toEqual([true, false]);
});
