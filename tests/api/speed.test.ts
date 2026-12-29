// A big pharmacy: 20,000 products with stock in both branches. The pages must stay fast.
// Before, the page Stock took 10 seconds and Home 2: the database picked a slow way to join the products.
import { afterAll, beforeAll, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { BASE, call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const BRANCH = "speed-branch";
const clean = async () => {
  // The history can never be deleted. Only these tests may, in their own branch.
  await testDb.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    await tx.stockMove.deleteMany({ where: { branchId: BRANCH } });
    await tx.stockCountLine.deleteMany({ where: { count: { branchId: BRANCH } } });
    await tx.stockCount.deleteMany({ where: { branchId: BRANCH } });
    await tx.deliveryLine.deleteMany({ where: { delivery: { branchId: BRANCH } } });
    await tx.delivery.deleteMany({ where: { branchId: BRANCH } });
    await tx.batch.deleteMany({ where: { branchId: BRANCH } });
    await tx.branch.deleteMany({ where: { id: BRANCH } });
  });
  await testDb.batch.deleteMany({ where: { id: { startsWith: "speed-" } } });
  await testDb.productUnit.deleteMany({ where: { productId: { startsWith: "speed-" } } });
  await testDb.product.deleteMany({ where: { id: { startsWith: "speed-" } } });
};
beforeAll(async () => {
  await clean();
  await testDb.$executeRaw`
    INSERT INTO "Product" (id, name, "searchText", "lowStock", "updatedAt")
    SELECT 'speed-' || n, 'Zz speed ' || n, 'zz speed ' || n, 10, '2020-01-01' FROM generate_series(1, 20000) n`;
  await testDb.$executeRaw`
    INSERT INTO "ProductUnit" (id, "productId", name, size, price)
    SELECT 'speed-' || n, 'speed-' || n, 'pill', 1, 2 FROM generate_series(1, 20000) n`;
  await testDb.$executeRaw`
    INSERT INTO "Batch" (id, "productId", "branchId", "batchNo", qty, cost, expiry, "updatedAt")
    SELECT 'speed-' || b.id || n || '-' || k, 'speed-' || n, b.id, 'S', n % 50, 1, '2098-01-01', '2020-01-01'
    FROM "Branch" b, generate_series(1, 20000) n, generate_series(1, 2) k`;
  await testDb.$executeRaw`ANALYZE "Product", "Batch", "ProductUnit"`;
}, 60_000);
afterAll(async () => {
  await clean();
  await testDb.$executeRaw`ANALYZE "Product", "Batch", "ProductUnit"`;
}, 60_000);

it.each([
  "/dashboard",
  "/stock?page=1&take=25",
  "/stock?page=1&take=25&show=low&sort=qty&dir=asc",
  "/stock?page=1&take=25&q=speed",
  "/stock/expiry?page=1&take=25",
  "/products?page=1&take=25&q=speed+199",
  "/search?q=speed",
])("%s is fast", async (path) => {
  const owner = await login(PHONES.owner);
  const from = performance.now();
  const r = await call(owner, "GET", path);
  expect(r.status).toBe(200);
  // Normally 0.3 seconds. The limit is high, because the test computers can be slow.
  expect(performance.now() - from).toBeLessThan(2500);
});

// Bug: "Something went wrong". Each product took one lock, and the database has room for about 13,000.
it("the first stock and a count of 16,000 products can be saved, and the numbers are right", async () => {
  const owner = await login(PHONES.owner);
  await testDb.branch.create({ data: { id: BRANCH, name: "Speed branch" } });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("First stock");
  ws.addRow(["Product code", "Unit 1", "Number of unit 1", "Batch number", "Expiry date", "Buying price of unit 1"]);
  for (let n = 1; n <= 16000; n++) ws.addRow([`speed-${n}`, "pill", (n % 9) + 1, `F${n}`, "03/2098", 2]);
  // Two lines with the same batch: one batch with both numbers.
  ws.addRow(["speed-1", "pill", 5, "f1", "03/2098", 2]);
  const r = await fetch(`${BASE}/api/v1/stock/first?save=1&branchId=${BRANCH}`, {
    method: "POST",
    headers: { authorization: `Bearer ${owner}` },
    body: new Uint8Array(await wb.xlsx.writeBuffer()),
  });
  expect(r.status, await r.text()).toBe(200);
  const stock = () => testDb.batch.aggregate({ where: { branchId: BRANCH }, _sum: { qty: true }, _count: true });
  const sum = Array.from({ length: 16000 }, (_, i) => ((i + 1) % 9) + 1).reduce((a, b) => a + b, 0) + 5;
  expect(await stock()).toEqual({ _sum: { qty: sum }, _count: 16000 });
  expect(await testDb.batch.findMany({ where: { branchId: BRANCH, productId: "speed-1" } })).toMatchObject([
    { qty: 7 },
  ]);

  const c = await call(owner, "POST", "/stock/counts", { branchId: BRANCH });
  expect(c.status, JSON.stringify(c.data)).toBe(200);
  const id = c.data.count.id as string;
  await testDb.$executeRaw`UPDATE "StockCountLine" l SET counted = b.qty + 1, expected = b.qty, "countedAt" = now() at time zone 'utc'
    FROM "Batch" b WHERE b.id = l."batchId" AND l."countId" = ${id}`;
  expect((await call(owner, "POST", `/stock/counts/${id}/send`, {})).status).toBe(200);
  const yes = await call(owner, "POST", `/stock/counts/${id}/decide`, { answer: "yes" });
  expect(yes.status, JSON.stringify(yes.data)).toBe(200);
  expect((await stock())._sum.qty).toBe(sum + 16000);
  const moves = await testDb.stockMove.findMany({
    where: { branchId: BRANCH, productId: "speed-1" },
    orderBy: { id: "asc" },
  });
  expect(moves.map((m) => [m.kind, m.qty, m.after])).toEqual([
    ["START", 2, 2],
    ["START", 5, 7],
    ["COUNT", 1, 8],
  ]);
}, 120_000);
