// The same day at the counter in other countries: other money, other tax. The numbers can be checked on paper.
import type { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, login, PHONES } from "./helpers";
import { testDb } from "./db";
import { openBox, sellLines } from "./shift";

const old: Record<string, Prisma.JsonObject> = {};
/** The kind of money can not change after the first sale, so the test writes it in the database. */
async function country(pharmacy: object, tax: object) {
  for (const [key, more] of [
    ["pharmacy", pharmacy],
    ["tax", tax],
  ] as const)
    await testDb.setting.update({ where: { key }, data: { value: { ...old[key], ...more } } });
  await new Promise((ok) => setTimeout(ok, 5200)); // the app keeps the settings for 5 seconds
}
beforeAll(async () => {
  for (const key of ["pharmacy", "tax"])
    old[key] = (await testDb.setting.findUniqueOrThrow({ where: { key } })).value as Prisma.JsonObject;
});
afterAll(() => country({}, {}));

describe.each([
  {
    name: "Uganda: no coins after the dot, 18% tax comes on top",
    pharmacy: { country: "UG", currency: "UGX", decimals: 0, timeZone: "Africa/Kampala" },
    tax: { on: true, percent: 18, inside: false },
    prices: { strip: 3500, pill: 333, cost: 2000 },
    // 2 x 3,500 + 4 x 333 = 8,332. Tax: 7,000 -> 1,260 and 1,332 -> 239.76 = 240. Together 9,832.
    sale: { subtotal: 8332, tax: 1500, total: 9832 },
    // 3 of the 20 pills of the strips: 8,260 x 3 / 20 = 1,239
    back: 1239,
  },
  {
    name: "Kuwait: 3 numbers after the dot, no tax",
    pharmacy: { country: "KW", currency: "KWD", decimals: 3, timeZone: "Asia/Kuwait" },
    tax: { on: false, percent: 0, inside: true },
    prices: { strip: 1.255, pill: 0.135, cost: 0.7 },
    // 2 x 1.255 + 4 x 0.135 = 2.510 + 0.540 = 3.050. 3 of 20 pills: 2.510 x 3 / 20 = 0.3765 = 0.377
    sale: { subtotal: 3.05, tax: 0, total: 3.05 },
    back: 0.377,
  },
])("$name", ({ pharmacy, tax, prices, sale, back }) => {
  it("sale, cash box, return, profit", async () => {
    await country(pharmacy, tax);
    const [owner, manager] = await Promise.all([login(PHONES.owner), login(PHONES.manager)]);
    const p = await call(owner, "POST", "/products", {
      name: `World ${randomUUID().slice(0, 8)}`,
      units: [
        { name: "strip", size: 10, price: prices.strip },
        { name: "pill", size: 1, price: prices.pill },
      ],
    });
    const productId = p.data.product.id as string;
    const got = { productId, unitSize: 10, qty: 10, cost: prices.cost, batchNo: "W1", expiry: "2099-01-31" };
    expect((await call(manager, "POST", "/deliveries", { kind: "START", lines: [got] })).status).toBe(200);
    const box = await openBox();
    const line = { productId, taxPercent: tax.percent };
    const id = await sellLines(
      box,
      [
        { ...line, unitSize: 10, qty: 2, price: prices.strip },
        { ...line, unitSize: 1, qty: 4, price: prices.pill },
      ],
      0,
      { inside: tax.inside, decimals: pharmacy.decimals },
    );
    const saved = await testDb.sale.findUniqueOrThrow({
      where: { id },
      include: { lines: { orderBy: { pos: "asc" } } },
    });
    expect({ subtotal: Number(saved.subtotal), tax: Number(saved.tax), total: Number(saved.total) }).toEqual(sale);
    expect(saved.currency).toBe(pharmacy.currency);

    const ret = await call(manager, "POST", `/sales/${id}/return`, {
      reason: "Wrong medicine",
      lines: [{ lineId: saved.lines[0].id, qty: 3 }],
      cash: true,
      shiftId: box.id,
    });
    expect(ret.status, JSON.stringify(ret.data)).toBe(200);
    expect(Number((await testDb.saleReturn.findFirstOrThrow({ where: { saleId: id } })).total)).toBe(back);
    const shift = (await call(manager, "GET", `/shifts/${box.id}`)).data;
    const want = Number((100 + sale.total - back).toFixed(3));
    const closed = await call(manager, "POST", `/shifts/${box.id}`, { countedCash: want });
    expect(closed.status, JSON.stringify(shift).slice(0, 300)).toBe(200);
    const end = await testDb.shift.findUniqueOrThrow({ where: { id: box.id } });
    expect([Number(end.expectedCash), Number(end.difference)]).toEqual([want, 0]);
    // 100 pills came, 24 were sold. The 3 that came back wait for the pharmacist.
    const stock = await testDb.batch.aggregate({ where: { productId }, _sum: { qty: true } });
    expect(stock._sum.qty).toBe(76);

    const day = new Date().toLocaleDateString("en-CA", { timeZone: pharmacy.timeZone });
    const report = (await call(owner, "GET", `/reports/profit?from=${day}&to=${day}`)).data;
    expect(JSON.stringify(report)).toContain(p.data.product.name);
  });
});
