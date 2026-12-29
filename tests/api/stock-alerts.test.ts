// Alerts for low stock, expiry dates and late bills, and the daily message on Telegram.
import { createServer, type Server } from "http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BASE, call, login, PHONES, sleep } from "./helpers";
import { testDb } from "./db";
import { closeWithDifference } from "./shift";

const runJobs = async () => {
  const r = await fetch(`${BASE}/api/v1/cron?force=1`, { headers: { authorization: "Bearer test-cron" } });
  expect(r.status).toBe(200);
  return (await r.json()) as Record<string, string>;
};
const texts: string[] = [];
let telegram: Server;
let owner = "",
  manager = "";
beforeAll(async () => {
  [owner, manager] = await Promise.all([PHONES.owner, PHONES.manager].map((p) => login(p)));
  telegram = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      if (req.url?.includes("sendMessage")) texts.push(JSON.parse(body).text);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, result: {} }));
    });
  });
  await new Promise<void>((ok, bad) =>
    telegram.once("error", bad).listen(4010, process.env.FAKE_TWILIO_HOST ?? "127.0.0.1", ok),
  );
});
afterAll(async () => {
  await call(owner, "PATCH", "/settings", { dailySummary: { on: false, hour: 20 } });
  await testDb.setting.deleteMany({ where: { key: "_dailySummarySent" } });
  await new Promise((ok) => telegram.close(ok));
});
const day = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

it("a low product, a batch that expires soon and a late bill are told one time, and only to the right people", async () => {
  await runJobs(); // the demo data is told now
  const name = `Alerty ${Date.now()}`;
  const p = await call(owner, "POST", "/products", { name, lowStock: 5, units: [{ name: "pill", size: 1, price: 2 }] });
  const s = await call(owner, "POST", "/suppliers", { name: `Late ${name}` });
  const d = await call(manager, "POST", "/deliveries", {
    supplierId: s.data.supplier.id,
    billNo: `B-${Date.now()}`,
    dueDate: day(3),
    lines: [{ productId: p.data.product.id, unitSize: 1, qty: 5, cost: 1, batchNo: "A1", expiry: day(20) }],
  });
  expect(d.status, JSON.stringify(d.data)).toBe(200);
  await testDb.delivery.updateMany({ where: { supplierId: s.data.supplier.id }, data: { dueDate: new Date(day(-2)) } });
  await runJobs();
  await runJobs();
  const alerts = async () =>
    (await testDb.alert.findMany({ where: { body: { contains: name } }, orderBy: { type: "asc" } })).map((a) => a.type);
  expect(await alerts()).toEqual(["bill_late", "expires_soon", "low_stock"]);
  const sees = async (phone: string) => {
    const { alerts } = (await call(await login(phone), "GET", `/alerts?page=1&pageSize=100`)).data;
    return alerts.filter((a: { body: string }) => a.body.includes(name)).length;
  };
  expect(await sees(PHONES.owner)).toBe(3);
  expect(await sees(PHONES.manager)).toBe(2); // no debts
  expect(await sees(PHONES.cashier)).toBe(0);
  expect(await sees(PHONES.otherManager)).toBe(0);
  // It is expired now: a new alert. New stock came, and later it is low again: told again.
  const batch = { productId: p.data.product.id };
  await testDb.batch.updateMany({ where: batch, data: { expiry: new Date(day(-3)), qty: 50 } });
  await runJobs();
  await testDb.batch.updateMany({ where: batch, data: { qty: 0 } });
  await runJobs();
  expect(await alerts()).toEqual(["bill_late", "expired", "expires_soon", "low_stock", "low_stock"]);
});

it("the day in one message on Telegram, one time a day; a cash difference comes at once", async () => {
  texts.length = 0;
  await closeWithDifference(-3);
  for (let i = 0; i < 25 && !texts.length; i++) await sleep(100);
  expect(texts.join("\n")).toContain("Cash difference: 3 KES too little");
  texts.length = 0;
  expect((await call(owner, "PATCH", "/settings", { dailySummary: { on: true, hour: 0 } })).status).toBe(200);
  await testDb.setting.deleteMany({ where: { key: "_dailySummarySent" } });
  expect((await runJobs())["telegram.summary"]).toContain("sent");
  await runJobs();
  const mine = texts.filter((t) => t.includes("📊"));
  expect(mine).toHaveLength(2); // one for each of the two phones of the test
  expect(mine[0]).toMatch(/Net sales: [\d,.]+ KES \(\d+ sales?\)/);
  expect(mine[0]).not.toMatch(/NaN|undefined/);
});
