// Signs that mean something to the database, half an emoji, and numbers that do not fit. On the running app.
import { beforeAll, describe, expect, it } from "vitest";
import { branch, call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const tag = `T${Date.now()}`;
let owner = "",
  manager = "";
beforeAll(async () => {
  [owner, manager] = await Promise.all([login(PHONES.owner), login(PHONES.manager)]);
});
let n = 0;
const product = async () =>
  (
    await call(owner, "POST", "/products", {
      name: `${tag} P${++n}`,
      units: [{ name: "pill", size: 1, price: 1 }],
    })
  ).data.product.id as string;
const supplier = async (name: string) => call(owner, "POST", "/suppliers", { name });
const batches = async (productId: string) =>
  Object.fromEntries((await testDb.batch.findMany({ where: { productId } })).map((b) => [b.batchNo, b.qty]));

describe("the signs _ % and \\ are normal letters", () => {
  it("batch LOT_1 is not batch LOT-1", async () => {
    const p = await product();
    for (const batchNo of ["LOT-1", "LOT_1", "LOTX1", "LOT%", "LOT\\", "lot_1"]) {
      const lines = [{ productId: p, unitSize: 1, qty: 10, cost: 1, batchNo, expiry: "2099-01-31" }];
      const r = await call(manager, "POST", "/deliveries", { kind: "START", lines });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
    }
    // Big and small letters are still the same batch.
    expect(await batches(p)).toEqual({ "LOT-1": 10, LOT_1: 20, LOTX1: 10, "LOT%": 10, "LOT\\": 10 });
  });
  it("also when a count finds a batch that is not in the system", async () => {
    const p = await product();
    const lines = [{ productId: p, unitSize: 1, qty: 10, cost: 1, batchNo: "C-1", expiry: "2099-01-31" }];
    await call(manager, "POST", "/deliveries", { kind: "START", lines });
    const count = (await call(manager, "POST", "/stock/counts", { title: tag })).data.count.id;
    const found = { productId: p, batchNo: "C_1", expiry: "2099-01-31", counted: 4 };
    expect((await call(manager, "POST", `/stock/counts/${count}/lines`, found)).status).toBe(200);
    expect((await call(manager, "POST", `/stock/counts/${count}/decide`, { answer: "yes" })).status).toBe(200);
    expect(await batches(p)).toEqual({ "C-1": 10, C_1: 4 });
  });
  it("bills, names and searches", async () => {
    const s = (await supplier(`${tag} A-1`)).data.supplier.id;
    expect((await supplier(`${tag} A_1`)).status).toBe(200);
    expect((await supplier(`${tag} a-1`)).status).toBe(409);
    const branchId = (await branch("Main Street")).id;
    const bill = (billNo: string) => call(owner, "POST", `/suppliers/${s}/old-bill`, { branchId, billNo, total: 5 });
    expect((await bill("B-7")).status).toBe(200);
    expect((await bill("B_7")).status).toBe(200);
    expect((await bill("b-7")).status).toBe(409);
    expect((await bill("B\\")).status).toBe(200);
    const find = async (q: string) =>
      (await call(owner, "GET", `/bills?page=1&supplierId=${s}&q=${encodeURIComponent(q)}`)).data.bills.map(
        (b: { billNo: string }) => b.billNo,
      );
    expect(await find("B_7")).toEqual(["B_7"]);
    expect(await find("%")).toEqual([]);
    expect((await find("b")).length).toBe(3);
  });
});

it("half an emoji (a text box that was full) and a number that does not fit give no crash", async () => {
  const r = await supplier(`${tag} \ud83d`);
  expect(r.status).toBe(200);
  expect(r.data.supplier.name).toBe(`${tag} \ufffd`);
  const p = await product();
  const line = { productId: p, unitSize: 1, qty: 100_000_000, cost: 1, batchNo: "", expiry: "2099-01-31" };
  const lines = Array.from({ length: 25 }, () => line); // more than 2 billion pills in one batch
  const big = await call(manager, "POST", "/deliveries", { kind: "START", lines });
  expect([big.status, big.data.error]).toEqual([400, "A number is too big. Please check the numbers."]);
  expect(await batches(p)).toEqual({});
  expect((await call(owner, "GET", "/sales?page=1&from=0000-01-01")).status).toBe(400);
});
