// The reports with a small example that anybody can count on paper, on a day long ago where nothing else happened.
import { randomUUID } from "crypto";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { REPORTS } from "../../src/modules/reports/kinds";
import { BASE, branch, call, login, newWorker, PHONES } from "./helpers";
import { testDb } from "./db";
import { openBox, sellLines } from "./shift";

let owner = "",
  manager = "",
  cashier = "",
  pillId = "";
// 14 June 2021 is a Monday. 21:30 UTC on the 14th is 00:30 on the 15th in Nairobi.
const DAY = "2021-06-14";
const at = (iso: string) => new Date(iso);
const names = { pill: `Reporty pill ${Date.now()}`, cream: `Reporty cream ${Date.now()}` };

/**
 * Tax 15% is inside the price of the pills, the cream has no tax.
 * Day 1: 2 strips of pills (2 x 11 = 22, buying 2 x 6 = 12) and 1 cream (50, buying 30), discount 7.20 = 10%.
 *        Net 64.80. Pills 19.80, tax 2.58. Cream 45.00.
 * Day 2: 1 strip of pills 11 (tax 1.43, buying 6). 5 pills of day 1 come back: 4.95 (tax 0.65), and go on sale again
 *        (buying 3). One more pill comes back: 0.99 (tax 0.12 or 0.13), and is thrown away.
 */
beforeAll(async () => {
  [owner, manager, cashier] = await Promise.all([PHONES.owner, PHONES.manager, PHONES.cashier].map((p) => login(p)));
  // The tests ran before on this database: the old sales go to another year.
  const range = { gte: at("2021-06-13T00:00:00Z"), lt: at("2021-06-17T00:00:00Z") };
  await testDb.sale.updateMany({ where: { at: range }, data: { at: at("2019-01-01T00:00:00Z") } });
  await testDb.saleReturn.updateMany({ where: { at: range }, data: { at: at("2019-01-01T00:00:00Z") } });
  const add = async (name: string, taxPercent: number, units: object[], unitSize: number, cost: number) => {
    const p = await call(owner, "POST", "/products", { name, taxPercent, units });
    expect(p.status, JSON.stringify(p.data)).toBe(200);
    const line = { productId: p.data.product.id, unitSize, qty: 10, cost, batchNo: "Q1", expiry: "2099-01-31" };
    expect((await call(manager, "POST", "/deliveries", { kind: "START", lines: [line] })).status).toBe(200);
    return p.data.product.id as string;
  };
  const pill = await add(
    names.pill,
    15,
    [
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
    10,
    6,
  );
  pillId = pill;
  const cream = await add(names.cream, 0, [{ name: "tube", size: 1, price: 50 }], 1, 30);
  const box = await openBox();
  const strips = (qty: number) => ({ productId: pill, unitSize: 10, qty, price: 11, taxPercent: 15 });
  const one = await sellLines(
    box,
    [strips(2), { productId: cream, unitSize: 1, qty: 1, price: 50, taxPercent: 0 }],
    7.2,
  );
  const two = await sellLines(box, [strips(1)]);
  const gone = await sellLines(box, [strips(3)]);
  expect((await call(manager, "POST", `/sales/${gone}/cancel`, { reason: "Typed two times" })).status).toBe(200);
  const { lines } = (await call(manager, "GET", `/sales/${one}/return`)).data;
  const lineId = lines.find((l: { name: string }) => l.name.startsWith("Reporty pill"))?.id ?? lines[0].id;
  for (const [qty, state] of [
    [5, "BACK"],
    [1, "GONE"],
  ]) {
    const r = await call(manager, "POST", `/sales/${one}/return`, {
      reason: "Wrong size",
      lines: [{ lineId, qty }],
      shiftId: box.id,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    const line = await testDb.saleReturnLine.findFirstOrThrow({ where: { lineId, state: "WAITING" } });
    expect((await call(manager, "POST", `/returns/${line.id}`, { state })).status).toBe(200);
  }
  await testDb.sale.updateMany({ where: { id: { in: [one, gone] } }, data: { at: at("2021-06-13T21:00:00Z") } }); // 0:00
  await testDb.sale.update({ where: { id: two }, data: { at: at("2021-06-14T21:30:00Z") } });
  await testDb.saleReturn.updateMany({ where: { saleId: one }, data: { at: at("2021-06-15T20:59:59Z") } }); // 23:59
});

const report = async (type: string, more = "", t = owner) =>
  (await call(t, "GET", `/reports/${type}?from=${DAY}&to=2021-06-15${more}`)).data;

describe("the numbers", () => {
  it("each day by itself: discounts, returns, tax and profit", async () => {
    const { rows } = await report("sales_day");
    const d1 = { when: DAY, sales: 1, sold: 64.8, discount: 7.2, returned: 0, net: 64.8, tax: 2.58, profit: 20.22 };
    expect(rows[0]).toEqual(d1); // 64.80 - 2.58 tax - 42 buying
    expect(rows[1]).toMatchObject({ when: "2021-06-15", sales: 1, sold: 11, discount: 0, returned: 5.94, net: 5.06 });
    // Tax 1.43 - 0.77. Buying 6 - 3: the pill that was thrown away does not come back.
    expect(rows[1].tax).toBeCloseTo(0.66, 1);
    expect(rows[1].profit).toBeCloseTo(5.06 - rows[1].tax - 3, 2);
    expect(rows[2]).toMatchObject({ _total: true, sales: 2, sold: 75.8, returned: 5.94, net: 69.86 });
  });
  it("every report of the same days has the same total", async () => {
    const total = async (type: string, key = "net") => {
      const { rows } = await report(type);
      const lines = rows.filter((r: { _total?: boolean }) => !r._total);
      return Math.round(lines.reduce((n: number, r: Record<string, number>) => n + r[key], 0) * 100) / 100;
    };
    for (const t of [
      "sales_day",
      "sales_week",
      "sales_month",
      "sales_branch",
      "sales_worker",
      "sales_product",
      "payments",
    ])
      expect(await total(t), t).toBe(69.86);
    expect(await total("tax", "total")).toBe(69.86);
    const profit = await total("sales_day", "profit");
    for (const t of ["sales_branch", "sales_worker", "sales_product", "profit"])
      expect(await total(t, "profit"), t).toBe(profit);
    expect(await total("tax", "tax")).toBe(await total("sales_day", "tax"));
  });
  it("many sales with odd buying prices: the profit is the same in every report, to the last cent", async () => {
    const day = (ago: number) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
    const totals = await Promise.all(
      ["sales_day", "sales_week", "sales_branch", "sales_worker", "sales_product", "profit"].map(async (t) => {
        const { rows } = (await call(owner, "GET", `/reports/${t}?from=${day(20)}&to=${day(2)}`)).data;
        return rows.length === 1 ? rows[0].profit : rows.at(-1).profit;
      }),
    );
    expect(totals[0]).toBeGreaterThan(0);
    for (const t of totals) expect(t).toBeCloseTo(totals[0], 6);
  });
  it("products, payments, returns, discounts and cancelled sales", async () => {
    const [products, profit, returns, discounts, cancelled, week, best] = await Promise.all(
      ["sales_product", "profit", "returns", "discounts", "cancelled", "sales_week", "best"].map((t) => report(t)),
    );
    expect(products.rows[0]).toMatchObject({ name: names.cream, qty: "1 tube", net: 45 });
    expect(products.rows[1]).toMatchObject({
      name: names.pill,
      sales: 2,
      qty: "3 strips",
      back: "6 pills",
      net: 24.86,
    });
    expect(profit.rows.find((r: { name: string }) => r.name === names.cream)).toMatchObject({
      profit: 15,
      percent: 33,
    });
    expect(returns.rows.map((r: { state?: string }) => r.state).sort()).toEqual([
      "On sale again",
      "Thrown away",
      undefined,
    ]);
    expect(returns.rows.at(-1)).toMatchObject({ _total: true, amount: 5.94 });
    expect(discounts.rows).toHaveLength(1);
    expect(discounts.rows[0]).toMatchObject({ percent: 10, discount: 7.2, subtotal: 72 });
    expect(cancelled.rows[0]).toMatchObject({ by: "Mark Manager", why: "Typed two times", total: 33 });
    expect(week.rows).toHaveLength(1);
    expect(week.rows[0].when).toBe(DAY);
    expect(best.rows[0]).toMatchObject({ place: 1, name: names.pill });
  });
  it("another branch has nothing of it", async () => {
    const garden = await branch("Garden Road");
    expect((await report("sales_product", `&branchId=${garden.id}`)).rows).toEqual([]);
    expect((await report("sales_day", `&branchId=${garden.id}`)).rows.at(-1)).toMatchObject({ net: 0, sales: 0 });
  });
  it("low stock, stock value and slow products are the same as in the stock", async () => {
    const [value, list] = await Promise.all([report("stock_value"), call(owner, "GET", "/stock?page=1&pageSize=1")]);
    const lines = value.rows.filter((r: { _total?: boolean }) => !r._total);
    expect(value.rows.at(-1).cost).toBeCloseTo(list.data.stockValue, 0);
    expect(lines.find((r: { name: string }) => r.name === names.cream)).toMatchObject({
      qty: "9 tubes",
      cost: 270,
      price: 450,
    });
    // 100 pills - 30 sold - 0 thrown away (they left already) + 5 back.
    expect(lines.find((r: { name: string }) => r.name === names.pill)).toMatchObject({ qty: "7 strips, 5 pills" });
    await call(owner, "GET", `/products/${pillId}`);
    await testDb.product.update({ where: { id: pillId }, data: { lowStock: 75 } });
    const low = await report("low_stock");
    expect(low.rows.find((r: { name: string }) => r.name === names.pill)).toMatchObject({
      branch: "Main Street",
      low: "7 strips, 5 pills",
    });
    await testDb.product.update({ where: { id: pillId }, data: { lowStock: 74 } });
    expect(JSON.stringify(await report("low_stock"))).not.toContain(names.pill);
    // 9 tubes, and 1 sold in 2 days: enough for 18 days, so not slow. In the next week nothing was sold.
    expect(JSON.stringify(await report("slow"))).not.toContain(names.cream);
    const slow = (await call(owner, "GET", "/reports/slow?from=2021-06-16&to=2021-06-22")).data;
    expect(slow.rows.find((r: { name: string }) => r.name === names.cream)).toMatchObject({
      sold: "Nothing",
      last: DAY,
      cost: 270,
    });
  });
  it("slow products: days that are still to come do not count", async () => {
    const units = [{ name: "tube", size: 1, price: 50 }];
    const name = `Fasty cream ${Date.now()}`;
    const productId = (await call(owner, "POST", "/products", { name, taxPercent: 0, units })).data.product.id;
    const line = { productId, unitSize: 1, qty: 10, cost: 30, batchNo: "Q1", expiry: "2099-01-31" };
    expect((await call(manager, "POST", "/deliveries", { kind: "START", lines: [line] })).status).toBe(200);
    await sellLines(await openBox(), [{ productId, unitSize: 1, qty: 1, price: 50, taxPercent: 0 }]);
    // 1 sold in about 2 days: the other 9 are enough for about 18 days. With the next 300 days it was "slow".
    const day = (plus: number) => new Date(Date.now() + plus * 864e5).toISOString().slice(0, 10);
    const r = await call(owner, "GET", `/reports/slow?from=${day(-1)}&to=${day(300)}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.data.rows)).not.toContain(name);
  });
  it("only real days are shown as days: a batch number like 2024-11 stays as it is", async () => {
    const { columns } = await report("expiry");
    const dayOf = (key: string) => columns.find((c: { key: string }) => c.key === key)?.day;
    expect(dayOf("expiry")).toBe(true);
    expect(dayOf("batch")).toBeUndefined();
  });
});

describe("rights", () => {
  it("a cashier opens no report, a manager only the own branch, and only the owner sees debts", async () => {
    expect((await call(cashier, "GET", "/reports")).status).toBe(403);
    for (const { key } of REPORTS) expect((await call(cashier, "GET", `/reports/${key}`)).status, key).toBe(403);
    const garden = await branch("Garden Road");
    const r = await report("sales_branch", `&branchId=${garden.id}`, manager);
    expect(r.branchName).toBe("Main Street");
    expect(r.rows).toHaveLength(1);
    expect((await call(manager, "GET", "/reports/debts")).status).toBe(403);
    expect((await call(manager, "GET", "/reports")).data.reports.map((x: { key: string }) => x.key)).not.toContain(
      "debts",
    );
    expect((await call(manager, "GET", "/reports/sales_day?format=xlsx")).status).toBe(403);
  });
  it("without the right to see buying prices there is no profit and no buying price anywhere", async () => {
    const role = await call(owner, "POST", "/roles", {
      name: `Reader ${randomUUID().slice(0, 8)}`,
      description: "",
      permissions: ["reports.view", "sales.view", "stock.view", "products.view"],
      allBranches: false,
      maxDiscount: 0,
    });
    expect(role.status, JSON.stringify(role.data)).toBe(200);
    const w = await newWorker(["cashier"]);
    await testDb.user.update({ where: { id: w.id }, data: { roles: { set: [{ id: role.data.role.id }] } } });
    const t = await login(w.phone, w.password);
    for (const { key } of REPORTS) {
      const r = await call(t, "GET", `/reports/${key}?from=${DAY}&to=2021-06-15`);
      if (["profit", "stock_value", "debts", "money_out", "cash"].includes(key)) expect(r.status, key).toBe(403);
      else {
        expect(r.status, key).toBe(200);
        expect(
          r.data.columns.map((c: { key: string }) => c.key),
          key,
        ).not.toContain("profit");
        for (const row of r.data.rows) expect([row.profit ?? null, row.cost ?? null], key).toEqual([null, null]);
      }
    }
    const home = (await call(t, "GET", "/dashboard")).data;
    expect(home.sales.today.profit).toBeNull();
  });
  it("Home: a cashier sees only the own sales", async () => {
    const mine = (await call(cashier, "GET", "/dashboard")).data;
    expect(mine.mine).toBe(true);
    expect(mine.sales.best).toEqual([]);
    const garden = (await call(await login(PHONES.otherCashier), "GET", "/dashboard")).data;
    const all = (await call(owner, "GET", "/dashboard")).data;
    expect(all.sales.today.net).toBeGreaterThanOrEqual(mine.sales.today.net + garden.sales.today.net);
    expect(all.waits.length).toBeGreaterThan(0);
  });
});

describe("dates and files", () => {
  it("wrong dates and wrong names are refused", async () => {
    const get = async (q: string) => (await call(owner, "GET", `/reports/${q}`)).status;
    expect(await get("nothing")).toBe(403);
    expect(await get("sales_day?from=2021-06-15&to=2021-06-14")).toBe(400);
    expect(await get("sales_day?from=2021-02-31&to=2021-06-14")).toBe(400);
    expect(await get("sales_day?from=hello")).toBe(400);
    expect(await get("sales_day?from=2001-01-01&to=2021-06-14")).toBe(400);
    expect(await get("sales_day?format=exe")).toBe(400);
    expect(await get("sales_day?branchId=nope")).toBe(400);
  });
  it("every report opens as Excel and as PDF, with the same total", async () => {
    const file = async (type: string, format: string) => {
      const r = await fetch(`${BASE}/api/v1/reports/${type}?from=${DAY}&to=2021-06-15&format=${format}`, {
        headers: { cookie: `pms_session=${owner}` },
      });
      expect(r.status, `${type} ${format}`).toBe(200);
      return Buffer.from(await r.arrayBuffer());
    };
    for (const { key } of REPORTS) {
      const [xlsx, pdf] = await Promise.all([file(key, "xlsx"), file(key, "pdf")]);
      expect(pdf.subarray(0, 5).toString(), key).toBe("%PDF-");
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(xlsx as never);
      if (key === "sales_day") {
        const ws = book.worksheets[0];
        const head = (ws.getRow(5).values as string[]).indexOf("Net sales");
        expect(ws.getRow(8).getCell(head).value).toBe(69.86);
        expect(ws.getRow(8).getCell(1).value).toBe("Total");
      }
    }
    expect(await testDb.activityLog.count({ where: { action: "report.download" } })).toBeGreaterThanOrEqual(40);
  });
});
