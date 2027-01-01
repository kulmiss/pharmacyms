// Stock on the running app: deliveries, batches, taking out, counts, transfers, rights, two workers at once.
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, branch, call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const tag = `S${Date.now()}`;
let owner = "",
  manager = "",
  stock = "",
  cashier = "",
  pharmacist = "",
  other = "",
  accountant = "",
  main = "",
  garden = "";
beforeAll(async () => {
  [owner, manager, stock, cashier, pharmacist, other, accountant] = await Promise.all(
    [
      PHONES.owner,
      PHONES.manager,
      PHONES.stock,
      PHONES.cashier,
      PHONES.pharmacist,
      PHONES.otherManager,
      PHONES.accountant,
    ].map((p) => login(p)),
  );
  main = (await branch("Main Street")).id;
  garden = (await branch("Garden Road")).id;
});

const UNITS = [
  { name: "box", size: 100, price: 100 },
  { name: "strip", size: 10, price: 11 },
  { name: "pill", size: 1, price: 1.2 },
];
let n = 0;
const product = async (more: object = {}) =>
  (await call(owner, "POST", "/products", { name: `${tag} P${++n}`, units: UNITS, ...more })).data.product as {
    id: string;
    name: string;
  };
const line = (productId: string, more: object = {}) => ({
  productId,
  unitSize: 100,
  qty: 3,
  cost: 60,
  batchNo: "B1",
  expiry: "2099-01-31",
  ...more,
});
const receive = (token: string, lines: object[], more: object = {}) =>
  call(token, "POST", "/deliveries", { lines, ...more });
const batches = async (id: string, token = owner) =>
  (await call(token, "GET", `/stock/product/${id}`)).data.batches as {
    id: string;
    branchId: string;
    qty: number;
    cost: number | null;
    batchNo: string;
    expiry: string | null;
  }[];
const qty = async (id: string, branchId = main) =>
  (await batches(id)).filter((b) => b.branchId === branchId).reduce((s, b) => s + b.qty, 0);
const moves = async (id: string) => (await call(owner, "GET", `/stock/moves?productId=${id}&page=1`)).data.moves;
/** The stock must always be the same as the sum of its history. */
const historyFits = async (id: string) => {
  const [now, was] = await Promise.all([
    testDb.batch.aggregate({ where: { productId: id }, _sum: { qty: true } }),
    testDb.stockMove.aggregate({ where: { productId: id }, _sum: { qty: true } }),
  ]);
  expect(was._sum.qty ?? 0).toBe(now._sum.qty ?? 0);
};

describe("a delivery", () => {
  it("3 boxes, 4 strips and 5 pills = 345 pills, with the cost of one pill", async () => {
    const p = await product();
    const r = await receive(manager, [
      line(p.id),
      line(p.id, { unitSize: 10, qty: 4, cost: 6 }),
      line(p.id, { unitSize: 1, qty: 5, cost: 0.6, batchNo: "B2" }),
    ]);
    expect(r.status).toBe(200);
    const b = await batches(p.id);
    expect(b.map((x) => [x.batchNo, x.qty, x.cost])).toEqual([
      ["B1", 340, 0.6],
      ["B2", 5, 0.6],
    ]);
    const m = await moves(p.id);
    expect(m).toHaveLength(3);
    expect(m[0]).toMatchObject({ kind: "RECEIVE", qty: 5, after: 345, userName: expect.any(String) });
    const d = (await call(manager, "GET", `/deliveries/${r.data.delivery.id}`)).data.delivery;
    expect(d.total).toBe(207); // 180 + 24 + 3
    const s = (await call(owner, "GET", `/stock?q=${encodeURIComponent(p.name)}&page=1`)).data;
    expect(s.products[0]).toMatchObject({ qty: 345, value: 207, expiry: "2099-01-31" });
    await historyFits(p.id);
  });
  it("the same batch on two days is one batch, with every buying price", async () => {
    // The database library looked for 8.345000000000001 instead of 8.345, so it made a second batch.
    const p = await product();
    const costs = [8.345, 1.005, 7.013, 0.1, 33.333, 1234.567, 19.99];
    const day = () =>
      receive(
        manager,
        costs.map((cost) => line(p.id, { unitSize: 1, qty: 2, cost, batchNo: `C${cost}` })),
      );
    expect([(await day()).status, (await day()).status]).toEqual([200, 200]);
    const b = await batches(p.id);
    expect(b.map((x) => x.qty)).toEqual(costs.map(() => 4));
    expect(b.map((x) => x.cost).sort()).toEqual([...costs].sort());
  });
  it("wrong values: nothing is saved", async () => {
    const p = await product();
    const bad: [object, RegExp][] = [
      [{ qty: 0 }, /number/i],
      [{ qty: 1.5 }, /whole/i],
      [{ qty: -1 }, /number/i],
      [{ unitSize: 7 }, /units of .* were changed/],
      [{ expiry: null }, /expiry date/i],
      [{ expiry: "2099-02-31" }, /date/i],
      [{ expiry: "2020-01-31" }, /expired already/],
      [{ cost: null }, /buying price/],
      [{ cost: -1 }, /less than 0/],
      [{ cost: 1.2345 }, /too many numbers/],
      [{ qty: 1_000_000_000 }, /too big/],
      [{ productId: "nope" }, /does not exist/],
    ];
    for (const [more, text] of bad) {
      const r = await receive(manager, [line(p.id), line(p.id, more)]);
      expect(r.status, JSON.stringify(more)).toBe(400 + (/changed/.test(text.source) ? 9 : 0));
      expect(r.data.error).toMatch(text);
    }
    expect((await receive(manager, [])).status).toBe(400);
    expect(await batches(p.id)).toEqual([]);
    // No expiry date is fine when the worker says so, and the first stock may be expired.
    expect((await receive(manager, [line(p.id, { expiry: null, noExpiry: true })])).status).toBe(200);
    expect((await receive(manager, [line(p.id, { expiry: "2020-01-31" })], { kind: "START" })).status).toBe(200);
  });
  it("a stock worker sees no buying prices; the last price is used", async () => {
    const p = await product();
    await receive(manager, [line(p.id)]);
    const r = await receive(stock, [line(p.id, { cost: 1, batchNo: "B9" })]);
    expect(r.status).toBe(200);
    expect((await batches(p.id)).find((b) => b.batchNo === "B9")!.cost).toBe(0.6);
    for (const path of [
      `/deliveries/${r.data.delivery.id}`,
      "/deliveries?page=1",
      "/stock?page=1",
      "/stock/expiry",
      `/stock/product/${p.id}`,
    ]) {
      const a = await call(stock, "GET", path);
      expect(a.status, path).toBe(200);
      expect(JSON.stringify(a.data), path).not.toMatch(/"(cost|total|value|stockValue|lastCost|paid)":"?\d+\.\d/);
    }
    expect((await call(stock, "GET", `/stock/product/${p.id}`)).data.lastCost).toBeNull();
    const d = await call(manager, "GET", `/deliveries/${r.data.delivery.id}`);
    expect(d.data.delivery.priced).toBe(false);
  });
  it("pressing Save two times saves one delivery", async () => {
    const p = await product();
    const send = () => call(manager, "POST", "/deliveries", { lines: [line(p.id)] }, { "x-form-key": `${tag}-once-1` });
    const r = await Promise.all([send(), send(), send()]);
    expect(r.filter((x) => x.status === 200).length).toBeGreaterThan(0);
    expect(await qty(p.id)).toBe(300);
  });
});

describe("rights and branches", () => {
  it("who may do what", async () => {
    const p = await product();
    await receive(manager, [line(p.id)]);
    const [b] = await batches(p.id);
    const tests: [string, string, string, object | undefined, number][] = [
      [cashier, "POST", "/deliveries", { lines: [line(p.id)] }, 403],
      [pharmacist, "POST", "/deliveries", { lines: [line(p.id)] }, 403],
      [accountant, "POST", "/deliveries", { lines: [line(p.id)], branchId: main }, 403],
      [cashier, "POST", "/stock/take-out", { reason: "Broken", items: [{ batchId: b.id, qty: 1 }] }, 403],
      [cashier, "GET", "/stock/counts", undefined, 403],
      [cashier, "GET", "/transfers", undefined, 403],
      [cashier, "GET", "/stock/buy", undefined, 403],
      [cashier, "PATCH", `/stock/batches/${b.id}`, { batchNo: "X", expiry: null }, 403],
      [cashier, "PUT", `/stock/product/${p.id}`, { shelf: "X", lowStock: null }, 403],
      [cashier, "GET", "/stock?page=1", undefined, 200],
      [stock, "POST", "/stock/first", {}, 403],
      // Another branch
      [other, "POST", "/stock/take-out", { reason: "Broken", items: [{ batchId: b.id, qty: 1 }] }, 404],
      [other, "PATCH", `/stock/batches/${b.id}`, { batchNo: "X", expiry: null }, 404],
      [manager, "POST", "/deliveries", { branchId: garden, lines: [line(p.id)] }, 403],
    ];
    for (const [token, method, path, body, status] of tests)
      expect((await call(token, method, path, body)).status, `${method} ${path}`).toBe(status);
    for (const path of [
      "/stock",
      "/stock/moves",
      "/stock/expiry",
      "/stock/counts",
      "/transfers",
      "/deliveries",
      "/stock/buy",
      "/stock/first",
    ])
      expect((await call(null, "GET", path)).status, path).toBe(401);
    expect(await batches(p.id, other)).toEqual([]); // sees only the own branch
    expect((await call(other, "GET", `/stock/moves?productId=${p.id}&branchId=${main}`)).data.total).toBe(0);
    expect(await qty(p.id)).toBe(300);
  });
});

describe("take out", () => {
  it("with a reason, never more than there is", async () => {
    const p = await product();
    await receive(manager, [line(p.id)]);
    const [b] = await batches(p.id);
    const out = (body: object) => call(pharmacist, "POST", "/stock/take-out", body);
    expect((await out({ items: [{ batchId: b.id, qty: 1 }] })).status).toBe(400);
    expect((await out({ reason: "Other", items: [{ batchId: b.id, qty: 1 }] })).status).toBe(400);
    const more = await out({ reason: "Broken", items: [{ batchId: b.id, qty: 301 }] });
    expect(more.status).toBe(409);
    expect(more.data.error).toMatch(/In stock: 3 boxes/);
    expect((await out({ reason: "Broken", note: "Fell down", items: [{ batchId: b.id, qty: 12 }] })).status).toBe(200);
    expect(await qty(p.id)).toBe(288);
    expect((await moves(p.id))[0]).toMatchObject({ kind: "REMOVE", qty: -12, after: 288, reason: "Broken: Fell down" });
  });
  it("many workers take the last ones at the same moment: never below 0", async () => {
    const p = await product();
    await receive(manager, [line(p.id, { unitSize: 1, qty: 5, cost: 1 })]);
    const [b] = await batches(p.id);
    const r = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        call(i % 2 ? pharmacist : stock, "POST", "/stock/take-out", {
          reason: "Lost",
          items: [{ batchId: b.id, qty: 1 }],
        }),
      ),
    );
    expect(r.filter((x) => x.status === 200)).toHaveLength(5);
    expect(r.filter((x) => x.status === 409)).toHaveLength(7);
    expect(await qty(p.id)).toBe(0);
    await historyFits(p.id);
  });
  it("the history cannot be changed or deleted, not even in the database", async () => {
    const m = await testDb.stockMove.findFirstOrThrow();
    await expect(testDb.stockMove.update({ where: { id: m.id }, data: { qty: 1 } })).rejects.toThrow();
    await expect(testDb.stockMove.delete({ where: { id: m.id } })).rejects.toThrow();
  });
});

describe("stock count", () => {
  const start = async (token: string, shelf: string) =>
    (await call(token, "POST", "/stock/counts", { shelf })).data.count;
  const lines = async (id: string) => (await call(manager, "GET", `/stock/counts/${id}?page=1`)).data.lines;
  const setup = async () => {
    const shelf = `${tag}-${++n}`;
    const p = await product({ shelf });
    await receive(manager, [line(p.id)]);
    return { p, shelf };
  };
  it("the stock changes only after the yes of a manager; sales after the counting are no mistake", async () => {
    const { p, shelf } = await setup();
    const c = await start(stock, shelf);
    const [l] = await lines(c.id);
    expect(l.expected).toBeNull();
    const put = (counted: unknown) => call(stock, "PUT", `/stock/counts/${c.id}/lines`, { lineId: l.id, counted });
    for (const wrong of [-1, 1.5, "4"]) expect((await put(wrong)).status).toBe(400);
    expect((await call(stock, "POST", `/stock/counts/${c.id}/send`, {})).status).toBe(400); // nothing counted
    expect((await put(290)).status).toBe(200);
    // After the counting 20 go out.
    await call(stock, "POST", "/stock/take-out", { reason: "Broken", items: [{ batchId: l.batch.id, qty: 20 }] });
    expect((await call(stock, "POST", `/stock/counts/${c.id}/send`, {})).status).toBe(200);
    expect((await put(1)).status).toBe(409);
    expect((await call(stock, "POST", `/stock/counts/${c.id}/decide`, { answer: "yes" })).status).toBe(403);
    expect((await call(other, "POST", `/stock/counts/${c.id}/decide`, { answer: "yes" })).status).toBe(404);
    expect(await qty(p.id)).toBe(280);
    const yes = await Promise.all(
      [1, 2, 3].map(() => call(manager, "POST", `/stock/counts/${c.id}/decide`, { answer: "yes" })),
    );
    expect(yes.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await qty(p.id)).toBe(270); // 290 counted, then 20 out
    expect((await moves(p.id))[0]).toMatchObject({ kind: "COUNT", qty: -10, after: 270 });
    await historyFits(p.id);
  });
  it("two workers count the same shelf: the difference is taken off one time", async () => {
    const { p, shelf } = await setup();
    const [a, b] = [await start(stock, shelf), await start(pharmacist, shelf)];
    for (const [c, counted] of [
      [a, 280],
      [b, 281],
    ] as const) {
      const [l] = await lines(c.id);
      expect((await call(stock, "PUT", `/stock/counts/${c.id}/lines`, { lineId: l.id, counted })).status).toBe(200);
    }
    for (const c of [a, b])
      expect((await call(manager, "POST", `/stock/counts/${c.id}/decide`, { answer: "yes" })).status).toBe(200);
    expect(await qty(p.id)).toBe(281);
    await historyFits(p.id);
  });
  it("count again, stop, and a batch that is not in the list", async () => {
    const { p, shelf } = await setup();
    const c = await start(stock, shelf);
    const found = { productId: p.id, batchNo: "NEW", expiry: "2098-01-31", counted: 7 };
    expect((await call(stock, "POST", `/stock/counts/${c.id}/lines`, found)).status).toBe(200);
    expect((await call(stock, "POST", `/stock/counts/${c.id}/lines`, found)).status).toBe(400);
    await call(stock, "POST", `/stock/counts/${c.id}/send`, {});
    expect((await call(manager, "POST", `/stock/counts/${c.id}/decide`, { answer: "again" })).status).toBe(200);
    const l = (await lines(c.id)).find((x: { batch: { batchNo: string } }) => x.batch.batchNo === "NEW");
    expect((await call(stock, "PUT", `/stock/counts/${c.id}/lines`, { lineId: l.id, counted: 8 })).status).toBe(200);
    expect((await call(manager, "POST", `/stock/counts/${c.id}/decide`, { answer: "yes" })).status).toBe(200);
    expect(await qty(p.id)).toBe(308);
    expect((await batches(p.id)).find((b) => b.batchNo === "NEW")).toMatchObject({ qty: 8, cost: 0.6 });
    const d = await start(stock, shelf);
    expect((await call(pharmacist, "POST", `/stock/counts/${d.id}/decide`, { answer: "stop" })).status).toBe(403);
    expect((await call(stock, "POST", `/stock/counts/${d.id}/decide`, { answer: "stop" })).status).toBe(200);
    expect(await qty(p.id)).toBe(308);
  });
});

describe("between branches", () => {
  const setup = async () => {
    const p = await product();
    await receive(manager, [line(p.id)]);
    const [b] = await batches(p.id);
    const send = (count: number, more: object = {}) =>
      call(stock, "POST", "/transfers", { toBranchId: garden, items: [{ batchId: b.id, qty: count }], ...more });
    return { p, b, send };
  };
  it("sent, on the way, received, with the same batch, date and buying price", async () => {
    const { p, b, send } = await setup();
    expect((await send(301)).status).toBe(409);
    expect((await send(1, { toBranchId: main })).status).toBe(400);
    const id = (await send(120)).data.transfer.id;
    expect([await qty(p.id), await qty(p.id, garden)]).toEqual([180, 0]);
    expect((await call(stock, "POST", `/transfers/${id}`, { do: "receive" })).status).toBe(403);
    const r = await Promise.all([1, 2, 3].map(() => call(other, "POST", `/transfers/${id}`, { do: "receive" })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 409, 409]);
    expect([await qty(p.id), await qty(p.id, garden)]).toEqual([180, 120]);
    expect((await batches(p.id)).find((x) => x.branchId === garden)).toMatchObject({
      batchNo: b.batchNo,
      expiry: b.expiry,
      cost: 0.6,
    });
    await historyFits(p.id);
  });
  it("before the part is turned off: the super admin reads that something is still on the way", async () => {
    const admin = await login(PHONES.superAdmin);
    const p = await product();
    await receive(stock, [line(p.id)]);
    const [b] = await batches(p.id);
    const sent = await call(stock, "POST", "/transfers", { toBranchId: garden, items: [{ batchId: b.id, qty: 5 }] });
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    const ask = async (enabled: boolean) =>
      (await call(admin, "POST", "/features", { key: "transfers", enabled })).data.plan.openWork as string[];
    expect((await ask(false))[0]).toMatch(/\d+ transfers? (is|are) on the way to a branch/);
    expect(await ask(true)).toEqual([]);
    expect((await call(admin, "GET", "/transfers?page=1")).status).toBe(200); // it only asked: nothing is off
  });
  it("less came: a note is needed; more than sent is not possible", async () => {
    const { p, send } = await setup();
    const id = (await send(120)).data.transfer.id;
    const l = (await call(other, "GET", `/transfers/${id}`)).data.lines[0];
    const get = (count: number, note = "") =>
      call(other, "POST", `/transfers/${id}`, { do: "receive", note, came: [{ lineId: l.id, qty: count }] });
    expect((await get(121, "more")).status).toBe(400);
    expect((await get(100)).status).toBe(400);
    expect((await get(100, "Two strips were broken")).status).toBe(200);
    expect(await qty(p.id, garden)).toBe(100);
  });
  it("stopped: the products go back; stop and receive at the same moment: only one works", async () => {
    const { p, send } = await setup();
    const id = (await send(120)).data.transfer.id;
    expect((await call(other, "POST", `/transfers/${id}`, { do: "cancel" })).status).toBe(403);
    const r = await Promise.all([
      call(stock, "POST", `/transfers/${id}`, { do: "cancel" }),
      call(other, "POST", `/transfers/${id}`, { do: "receive" }),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await qty(p.id)) + (await qty(p.id, garden))).toBe(300);
    await historyFits(p.id);
  });
});

describe("expiry, low stock and what to buy", () => {
  it("a branch or a product that is turned off is not low: nobody buys for it", async () => {
    const made = await call(owner, "POST", "/branches", { name: `Closed ${tag}` });
    const closed = made.data.branch.id as string;
    const [p, off] = [await product({ lowStock: 400 }), await product({ lowStock: 400 })];
    await receive(owner, [line(p.id)], { branchId: closed });
    await receive(owner, [line(off.id)], { branchId: main });
    const low = async (x: { name: string }) =>
      (await call(owner, "GET", `/stock?show=low&q=${encodeURIComponent(x.name)}&page=1`)).data.total as number;
    expect([await low(p), await low(off)]).toEqual([1, 1]);
    expect((await call(owner, "PATCH", `/branches/${closed}`, { active: false })).status).toBe(200);
    expect((await call(owner, "PATCH", `/products/${off.id}`, { active: false })).status).toBe(200);
    expect([await low(p), await low(off)]).toEqual([0, 0]);
  });
  it("the lists", async () => {
    const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    const p = await product({ lowStock: 400 });
    await receive(
      manager,
      [-5, 20, 45, 80, 200].map((d, i) => line(p.id, { expiry: day(d), batchNo: `E${i}`, unitSize: 10, qty: 1 })),
      { kind: "START" },
    );
    const list = async (show: string) =>
      (
        await call(manager, "GET", `/stock/expiry?show=${show}&q=${encodeURIComponent(p.name)}&page=1`)
      ).data.batches.map((b: { batchNo: string }) => b.batchNo);
    expect(await list("expired")).toEqual(["E0"]);
    expect(await list("30")).toEqual(["E1"]);
    expect(await list("60")).toEqual(["E1", "E2"]);
    expect(await list("90")).toEqual(["E1", "E2", "E3"]);
    const low = await call(manager, "GET", `/stock?show=low&q=${encodeURIComponent(p.name)}&page=1`);
    expect(low.data.products[0]).toMatchObject({ id: p.id, low: true, qty: 50 });
    const buy = async () =>
      (await call(manager, "GET", "/stock/buy")).data.products.find((x: { id: string }) => x.id === p.id);
    expect(await buy()).toMatchObject({ stock: 40, buy: 360 }); // expired is not counted
    // Another lowest stock for this branch only.
    expect((await call(manager, "PUT", `/stock/product/${p.id}`, { shelf: "Z9", lowStock: 10 })).status).toBe(200);
    expect(await buy()).toBeUndefined();
  });
  it("a wrong expiry date can be corrected, with old and new in the Activity Log", async () => {
    const p = await product();
    await receive(manager, [line(p.id)]);
    const [b] = await batches(p.id);
    expect((await call(stock, "PATCH", `/stock/batches/${b.id}`, { batchNo: "B7", expiry: "2098-02-28" })).status).toBe(
      200,
    );
    expect((await batches(p.id))[0]).toMatchObject({ batchNo: "B7", expiry: "2098-02-28", qty: 300 });
    const log = await testDb.activityLog.findFirstOrThrow({ where: { action: "stock.batch", entityId: b.id } });
    expect(log).toMatchObject({ before: { batchNo: "B1", expiry: "2099-01-31" }, after: { batchNo: "B7" } });
  });
});

describe("the first stock from Excel", () => {
  const file = async (rows: Record<string, string | number | Date>[]) => {
    const res = await fetch(`${BASE}/api/v1/stock/first`, { headers: { authorization: `Bearer ${owner}` } });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const ws = wb.worksheets[0];
    const head = (ws.getRow(1).values as string[]).slice(1);
    for (const r of rows)
      ws.addRow(head.map((h) => r[h] ?? "")).eachCell((c) => {
        if (c.value instanceof Date) c.numFmt = "d-mmm";
      });
    return Buffer.from(await wb.xlsx.writeBuffer());
  };
  const send = async (token: string, body: Buffer, q: string) => {
    const res = await fetch(`${BASE}/api/v1/stock/first?${q}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: new Uint8Array(body),
    });
    return { status: res.status, data: await res.json() };
  };
  it("shows mistakes, saves one time, with the right cost of one pill", async () => {
    const p = await product({
      units: [
        { name: "box", size: 30, price: 30 },
        { name: "pill", size: 1, price: 1 },
      ],
    });
    // Its own branch, so other tests do not see it.
    const b = await testDb.branch.create({ data: { name: `${tag} Excel` } });
    const ok = {
      "Product code": p.id,
      "Number of unit 1": 2,
      "Number of unit 2": 5,
      "Batch number": "X1",
      "Expiry date": "03/2098",
      "Buying price of unit 1": 100,
    };
    const bad = await file([
      { ...ok, "Expiry date": "33/2098" },
      { ...ok, "Number of unit 1": "two" },
      { ...ok, "Number of unit 3": 1 },
      { ...ok, "Product code": "nope" },
      { ...ok, "Buying price of unit 1": "" },
    ]);
    const c = await send(owner, bad, `branchId=${b.id}`);
    expect(c.data.check.problems).toHaveLength(5);
    expect((await send(owner, bad, `branchId=${b.id}&save=1`)).status).toBe(400);
    expect(await qty(p.id, b.id)).toBe(0);

    // A column with another name: before, these products looked like they are not there.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await file([ok])) as never);
    const head = wb.worksheets[0].getRow(1);
    head.getCell((head.values as string[]).indexOf("Number of unit 1")).value = "Boxes";
    const other = await send(owner, Buffer.from(await wb.xlsx.writeBuffer()), `branchId=${b.id}`);
    expect([other.status, other.data.error]).toEqual([400, expect.stringContaining('"Boxes"')]);

    const good = await file([ok, { ...ok, "Batch number": "X2", "Number of unit 1": "" }]);
    const check = (await send(owner, good, `branchId=${b.id}`)).data.check;
    expect(check).toMatchObject({ lines: 2, products: 1, problems: [] });
    expect(check.value).toBeCloseTo(233.33, 1); // 70 pills at 100 / 30
    const r = await Promise.all([1, 2].map(() => send(owner, good, `branchId=${b.id}&save=1`)));
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await qty(p.id, b.id)).toBe(70);
    expect((await batches(p.id))[0].cost).toBeCloseTo(3.333333, 6);
    // The delivery shows whole boxes when it can, with the price that was typed. So a person can check and correct it.
    const lines = await testDb.deliveryLine.findMany({ where: { productId: p.id }, orderBy: { batchNo: "asc" } });
    expect(lines.map((l) => [l.qty, l.unitName, Number(l.cost)])).toEqual([
      [65, "pill", 3.333],
      [5, "pill", 3.333],
    ]);
    expect((await send(stock, good, "")).status).toBe(403);
    await testDb.branch.update({ where: { id: b.id }, data: { active: false } });
    expect((await send(owner, Buffer.from("no excel"), `branchId=${b.id}`)).status).toBe(400);
  });
  it("0 is the same as empty, and a batch number that Excel made a date is a mistake", async () => {
    const [none, some] = [await product({}), await product({})];
    const row = {
      "Product code": some.id,
      "Number of unit 1": 1,
      "Expiry date": "03/2098",
      "Buying price of unit 1": 1,
    };
    const b = await testDb.branch.create({ data: { name: `${tag} Zero` } });
    const f = await file([{ "Product code": none.id, "Number of unit 1": 0 }, row]);
    expect((await send(owner, f, `branchId=${b.id}`)).data.check).toMatchObject({
      lines: 1,
      products: 1,
      problems: [],
    });
    // The date looks like a good batch number ("2024-11-01"), but the box says something else.
    const day = { ...row, "Batch number": new Date("2024-11-01T00:00:00Z") };
    const { problems } = (await send(owner, await file([day]), `branchId=${b.id}`)).data.check;
    expect(problems).toEqual([expect.objectContaining({ column: "Batch number" })]);
    await testDb.branch.update({ where: { id: b.id }, data: { active: false } });
  });
  it("cheap pills: the delivery has boxes, and the price of a box can be corrected exactly", async () => {
    const p = await product({
      units: [
        { name: "box", size: 1000, price: 9 },
        { name: "strip", size: 10, price: 0.1 },
        { name: "pill", size: 1, price: 0.01 },
      ],
    });
    const b = await testDb.branch.create({ data: { name: `${tag} Cheap` } });
    const row = { "Product code": p.id, "Expiry date": "03/2098", "Buying price of unit 1": 2.45 };
    const f = await file([
      { ...row, "Number of unit 1": 12, "Batch number": "C1" },
      { ...row, "Number of unit 2": 3, "Batch number": "C2" },
    ]);
    const saved = await send(owner, f, `branchId=${b.id}&save=1`);
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    const id = saved.data.saved.id;
    const d = (await call(owner, "GET", `/deliveries/${id}`)).data.delivery;
    const line = (no: string) => d.lines.find((l: { batchNo: string }) => l.batchNo === no);
    expect([line("C1").qty, line("C1").unitName, line("C1").cost]).toEqual([12, "box", 2.45]);
    expect([line("C2").qty, line("C2").unitName]).toEqual([3, "strip"]);
    expect(await qty(p.id, b.id)).toBe(12_030);
    expect(d.total).toBe(29.47); // 29.40 + 0.07
    // Only the lines that changed are sent.
    const fix = { supplierId: null, billNo: "", dueDate: null, lines: [{ id: line("C1").id, cost: 2.5 }] };
    expect((await call(owner, "PATCH", `/deliveries/${id}`, fix)).status).toBe(200);
    expect((await batches(p.id)).map((x) => x.cost).sort()).toEqual([0.00245, 0.0025]);
    await testDb.branch.update({ where: { id: b.id }, data: { active: false } });
  });
});

describe("a pharmacy with one branch", () => {
  it("the owner does not have to pick it; with two branches the owner does", async () => {
    const p = await product();
    const send = () => receive(owner, [line(p.id)]);
    expect((await send()).status).toBe(400);
    const others = await testDb.branch.findMany({ where: { active: true, id: { not: main } }, select: { id: true } });
    const ids = { where: { id: { in: others.map((b) => b.id) } } };
    await testDb.branch.updateMany({ ...ids, data: { active: false } });
    try {
      expect((await send()).status).toBe(200);
    } finally {
      await testDb.branch.updateMany({ ...ids, data: { active: true } });
    }
    expect((await batches(p.id)).map((b) => b.branchId)).toEqual([main]);
  });
});
