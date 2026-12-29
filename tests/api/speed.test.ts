// A big pharmacy: 20,000 products with stock in both branches. The pages must stay fast.
// Before, the page Stock took 10 seconds and Home 2: the database picked a slow way to join the products.
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const clean = async () => {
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
