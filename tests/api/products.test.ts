// Products: rights, units, prices, search and the Excel import, on the running app.
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const tag = `T${Date.now()}`;
let owner = "",
  stock = "",
  cashier = "",
  manager = "";
beforeAll(async () => {
  [owner, stock, cashier, manager] = await Promise.all(
    [PHONES.owner, PHONES.stock, PHONES.cashier, PHONES.manager].map((p) => login(p)),
  );
});

const units = () => [
  { name: "box", size: 100, price: 100 },
  { name: "strip", size: 10, price: 11 },
  { name: "pill", size: 1, price: 1.2 },
];
const make = async (name: string, more: object = {}, token = owner) =>
  call(token, "POST", "/products", { name: `${tag} ${name}`, units: units(), ...more });
const change = (token: string, p: { id: string; updatedAt: string }, product: object) =>
  call(token, "PUT", `/products/${p.id}`, { product: { ...p, ...product }, seen: p.updatedAt });
const history = async (id: string) => (await call(owner, "GET", `/products/prices?productId=${id}&page=1`)).data;

describe("add and change", () => {
  it("the owner adds a product; the first prices are in the history", async () => {
    const r = await make("First", { generic: "Paracetamol", strength: "500 mg", needsPaper: true });
    expect(r.status).toBe(200);
    expect(r.data.product).toMatchObject({ needsPaper: true, active: true, taxPercent: null });
    expect(r.data.product.units.map((u: { name: string }) => u.name)).toEqual(["box", "strip", "pill"]);
    const h = await history(r.data.product.id);
    expect(h.total).toBe(3);
    expect(h.changes[0]).toMatchObject({ oldPrice: null, userName: "Olivia Owner" });
  });
  it("a new price: old and new price, who and when", async () => {
    const p = (await make("Price")).data.product;
    const next = p.units.map((u: { name: string }) => (u.name === "strip" ? { ...u, price: 12.5 } : u));
    expect((await change(owner, p, { units: next })).status).toBe(200);
    const h = await history(p.id);
    expect(h.total).toBe(4);
    expect(h.changes[0]).toMatchObject({ unitName: "strip", oldPrice: 11, newPrice: 12.5 });
  });
  it("workers without the right to set prices", async () => {
    expect((await make("Stock price", {}, stock)).status).toBe(403);
    const r = await make("Stock", { units: [{ name: "bottle", size: 1, price: 0 }] }, stock);
    expect(r.status).toBe(200);
    const p = r.data.product;
    expect((await change(stock, p, { units: [{ ...p.units[0], price: 5 }] })).status).toBe(403);
    expect((await change(manager, p, { units: [{ ...p.units[0], price: 5 }] })).status).toBe(403);
    // Other things are fine.
    expect((await change(stock, p, { shelf: "B7" })).data.product.shelf).toBe("B7");
    expect((await make("Cashier", {}, cashier)).status).toBe(403);
    expect((await call(cashier, "PATCH", `/products/${p.id}`, { active: false })).status).toBe(403);
    expect((await call(cashier, "GET", "/products?page=1")).status).toBe(200);
    expect((await call(null, "GET", "/products?page=1")).status).toBe(401);
  });
  it("wrong values", async () => {
    const bad: [object, RegExp][] = [
      [{ name: "" }, /name/i],
      [{ units: [] }, /at least one unit/],
      [{ units: [{ name: "pill", size: 1, price: 1.234 }] }, /2 numbers after the dot/],
      [
        {
          units: [
            { name: "box", size: 15, price: 1 },
            { name: "strip", size: 10, price: 1 },
            { name: "pill", size: 1, price: 1 },
          ],
        },
        /whole number/,
      ],
      [{ kind: "FOOD" }, /kind/i],
      [{ lowStock: -1 }, /less than 0/],
      [{ photoUrl: "https://example.com/x.png" }, /photo/],
    ];
    for (const [more, words] of bad) {
      const r = await make("Bad", more);
      expect(r.status, JSON.stringify(more)).toBe(400);
      expect(r.data.error).toMatch(words);
    }
  });
  it("the same product is saved one time, also with two clicks at the same moment", async () => {
    const all = await Promise.all(Array.from({ length: 5 }, () => make("Twice")));
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
    expect(all.filter((r) => r.status === 400)).toHaveLength(4);
    expect((await make("twice", { maker: "Other maker" })).status).toBe(200);
  });
  it("two people change the same product: the second one gets a message, nothing is lost", async () => {
    const p = (await make("Both")).data.product;
    const all = await Promise.all([change(owner, p, { shelf: "A1" }), change(owner, p, { shelf: "B2" })]);
    expect(all.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("one barcode belongs to one product", async () => {
    const code = `${Date.now()}`;
    const u = (barcode: string | null) => [{ name: "pill", size: 1, price: 1, barcode }];
    const a = (await make("Code A", { units: u(code) })).data.product;
    const r = await make("Code B", { units: u(code) });
    expect(r.status).toBe(400);
    expect(r.data.error).toContain("Code A");
    // Found with the barcode.
    const found = (await call(cashier, "GET", `/products?page=1&q=${code}`)).data;
    expect(found.products.map((p: { id: string }) => p.id)).toEqual([a.id]);
  });
  it("units can change places, get new names and go away", async () => {
    const p = (await make("Swap")).data.product;
    const [box, strip, pill] = p.units;
    const r = await change(owner, p, {
      units: [
        { ...strip, size: 100 },
        { ...box, size: 10 },
        { ...pill, name: "tablet" },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.data.product.units.map((u: { name: string; size: number }) => [u.name, u.size])).toEqual([
      ["strip", 100],
      ["box", 10],
      ["tablet", 1],
    ]);
    const less = await change(owner, r.data.product, { units: [r.data.product.units[2]] });
    expect(less.data.product.units).toHaveLength(1);
    expect((await history(p.id)).changes.filter((c: { newPrice: number | null }) => c.newPrice === null)).toHaveLength(
      2,
    );
  });
  it("with stock, the smallest unit cannot become another one", async () => {
    const p = (await make("Used")).data.product;
    const branch = await testDb.branch.findFirstOrThrow();
    await testDb.batch.create({ data: { productId: p.id, branchId: branch.id, qty: 0 } });
    const smaller = [
      { ...p.units[0], size: 200 },
      { ...p.units[1], size: 20 },
      { ...p.units[2], size: 2 },
      { name: "half", size: 1, price: 0.6 },
    ];
    const r = await change(owner, p, { units: smaller });
    expect(r.status).toBe(400);
    expect(r.data.error).toMatch(/counted in "pill"/);
    // A new name and another box are fine.
    expect(
      (await change(owner, p, { units: [{ ...p.units[0], size: 50 }, p.units[1], { ...p.units[2], name: "tablet" }] }))
        .status,
    ).toBe(200);
  });
  it("a product is turned off, never deleted", async () => {
    const p = (await make("Off")).data.product;
    expect((await call(owner, "DELETE", `/products/${p.id}`)).status).toBe(405);
    expect((await call(owner, "PATCH", `/products/${p.id}`, { active: false })).data.product.active).toBe(false);
    const ids = async (show: string) =>
      (await call(owner, "GET", `/products?page=1&take=100&show=${show}&q=${tag} Off`)).data.products.map(
        (x: { id: string }) => x.id,
      );
    expect(await ids("")).not.toContain(p.id);
    expect(await ids("off")).toContain(p.id);
    expect((await make("Off")).data.error).toMatch(/turned off/);
  });
  it("nobody can change or delete the price history in the database", async () => {
    const row = await testDb.priceChange.findFirstOrThrow();
    await expect(testDb.priceChange.update({ where: { id: row.id }, data: { newPrice: 1 } })).rejects.toThrow();
    await expect(testDb.priceChange.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});

describe("search", () => {
  const names = async (q: string) =>
    (await call(cashier, "GET", `/products?page=1&q=${encodeURIComponent(q)}`)).data.products.map(
      (p: { name: string }) => p.name,
    );
  it("name, general name, strength in both ways, part of a word", async () => {
    for (const q of ["painex", "PARACETAMOL 500", "paracetamol 500mg", "painex 500 mg"])
      expect(await names(q), q).toContain("Painex");
    expect(await names("amox")).toEqual(expect.arrayContaining(["Amoxidem", "Amoxicillin Sample"]));
    expect(await names("500 amox")).toContain("Amoxidem");
  });
  it("typing mistakes", async () => {
    for (const [q, name] of [
      ["paracetmol", "Painex"],
      ["amoxcilin", "Amoxidem"],
      ["ibuprofin", "Ibumax"],
      ["omeprazol", "Omezdem"],
    ])
      expect(await names(q), q).toContain(name);
    expect(await names("zzzzqqqq")).toEqual([]);
  });
  it("letters that mean something in a search are only letters", async () => {
    for (const q of ["%", "_", "\\", "'", '"; drop', "()", "\u0000"]) {
      const r = await call(cashier, "GET", `/products?page=1&q=${encodeURIComponent(q)}`);
      expect(r.status, q).toBe(200);
    }
    expect(await names("%%%%")).toEqual([]);
  });
  it("the quick search shows products", async () => {
    const r = await call(cashier, "GET", "/search?q=painex");
    expect(r.data.products[0].name).toMatch(/^Painex/);
    expect(r.data.workers).toEqual([]);
  });
});

describe("Excel", () => {
  const send = async (token: string, lines: (string | number)[][], q = "") => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Products");
    ws.addRow([
      "Name",
      "Strength",
      "Unit 1",
      "Price of unit 1",
      "Unit 2",
      "How many of unit 2 in unit 1",
      "Price of unit 2",
      "Barcode of unit 1",
    ]);
    for (const l of lines) ws.addRow(l);
    const res = await fetch(`${BASE}/api/v1/products/import${q}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: new Uint8Array(await wb.xlsx.writeBuffer()),
    });
    return { status: res.status, data: await res.json() };
  };
  const line = (name: string, ...rest: (string | number)[]) => [`${tag} ${name}`, ...rest];
  const byName = (name: string) =>
    testDb.product.findFirstOrThrow({
      where: { name: `${tag} ${name}` },
      include: { units: { orderBy: { size: "desc" } }, prices: true },
    });

  // Bug: when a coworker saved any product at that moment, the whole import was refused.
  it("works while coworkers save products", async () => {
    let busy = true;
    const coworker = (async () => {
      for (let i = 0; busy; i++) {
        const r = await call(manager, "POST", "/products", {
          name: `${tag} busy ${i}`,
          units: [{ name: "box", size: 1, price: 0 }],
        });
        expect(r.status, JSON.stringify(r.data)).toBe(200);
        await new Promise((r) => setTimeout(r, 25));
      }
    })();
    try {
      // A long file, so somebody surely saves in the middle.
      const lines = Array.from({ length: 1500 }, (_, i) => line(`Busy file ${i}`, "", "box", 5));
      expect((await send(owner, lines, "?save=1")).data).toEqual({ saved: { fresh: 1500, change: 0 } });
    } finally {
      busy = false;
      await coworker;
    }
  });
  it("first only a check, then the save; again gives no doubles", async () => {
    const lines = [line("X1", "5 mg", "box", 50, "pill", 10, 6), line("X2", "", "bottle", 80)];
    const check = (await send(owner, lines)).data.check;
    expect(check).toMatchObject({ total: 2, fresh: 2, change: 0, problems: [] });
    expect(await testDb.product.count({ where: { name: `${tag} X1` } })).toBe(0);
    expect((await send(owner, lines, "?save=1&change=1")).data.saved).toEqual({ fresh: 2, change: 0 });
    const x1 = await byName("X1");
    expect(x1.units.map((u) => [u.name, u.size, Number(u.price)])).toEqual([
      ["box", 10, 50],
      ["pill", 1, 6],
    ]);
    expect(x1.prices).toHaveLength(2);
    expect((await send(owner, lines)).data.check).toMatchObject({ fresh: 0, change: 0, unchanged: 2 });
    expect((await send(owner, lines, "?save=1&change=1")).status).toBe(400);
  });
  it("changes only the cells that are filled in", async () => {
    await make("X3", {
      shelf: "A9",
      generic: "Test",
      units: [
        { name: "box", size: 10, price: 50, barcode: `9${Date.now()}` },
        { name: "pill", size: 1, price: 6 },
      ],
    });
    const lines = [line("X3", "", "box", 55, "pill", 10)];
    expect((await send(owner, lines)).data.check).toMatchObject({ change: 1, fresh: 0 });
    // Without the tick: nothing to do.
    expect((await send(owner, lines, "?save=1")).status).toBe(400);
    expect((await send(owner, lines, "?save=1&change=1")).data).toEqual({ saved: { fresh: 0, change: 1 } });
    const p = await byName("X3");
    expect(p).toMatchObject({ shelf: "A9", generic: "Test" });
    expect(p.units.map((u) => Number(u.price))).toEqual([55, 6]);
    expect(p.units[0].barcode).toMatch(/^9/);
    expect(p.prices).toHaveLength(3);
  });
  // Bug: a short price list with only the pill took away the box and its price, without a word.
  it("a unit that is not in the file is never taken away", async () => {
    const units = [
      { name: "box", size: 10, price: 50 },
      { name: "pill", size: 1, price: 6 },
    ];
    await make("X9", { units });
    const only = [line("X9", "", "pill", 7)];
    const { check } = (await send(owner, only)).data;
    expect(check).toMatchObject({ change: 0, badRows: 1 });
    expect(check.problems[0].text).toMatch(/^This product also has the unit "box"\. /);
    expect((await send(owner, only, "?save=1&change=1&skipBad=1")).status).toBe(400);
    expect((await byName("X9")).units.map((u) => Number(u.price))).toEqual([50, 6]);
    // Another name for a unit is still fine.
    expect((await send(owner, [line("X9", "", "pack", 50, "pill", 10, 6)], "?save=1&change=1")).status).toBe(200);
    expect((await byName("X9")).units.map((u) => u.name)).toEqual(["pack", "pill"]);
  });
  it("mistakes stop the save, or only the good lines are saved", async () => {
    const lines = [line("X4", "", "box", "many"), line("X5", "", "box", 5)];
    const { check } = (await send(owner, lines)).data;
    expect(check).toMatchObject({ badRows: 1, fresh: 1 });
    expect(check.problems[0]).toMatchObject({ row: 2, column: "Price of unit 1" });
    expect((await send(owner, lines, "?save=1")).status).toBe(400);
    expect(await testDb.product.count({ where: { name: `${tag} X5` } })).toBe(0);
    expect((await send(owner, lines, "?save=1&skipBad=1")).data.saved.fresh).toBe(1);
  });
  // Bug: these stopped the whole file, with a message that did not say which line or product.
  it("a line that does not fit the old product is shown with its line number", async () => {
    const code = `8${Date.now()}`;
    await make("X7", {
      units: [
        { name: "box", size: 10, price: 50 },
        { name: "pill", size: 1, price: 6, barcode: code },
      ],
    });
    const { id } = await byName("X7");
    const branchId = (await testDb.branch.findFirstOrThrow()).id;
    const batch = await testDb.batch.create({ data: { productId: id, branchId, batchNo: "X7", qty: 10 } });
    // Another smallest unit, and a barcode that the pill of this product has already.
    const lines = [line("X8", "", "box", 5), line("X7", "", "box", 50, "tablet", 10, 6)];
    const a = (await send(owner, lines)).data.check;
    expect(a).toMatchObject({ fresh: 1, change: 0, badRows: 1 });
    expect(a.problems[0]).toMatchObject({ row: 3, column: "Unit 1", text: expect.stringMatching(/counted in "pill"/) });
    const b = (await send(owner, [line("X7", "", "box", 50, "pill", 10, 6, code)])).data.check;
    expect(b.problems[0]).toMatchObject({ row: 2, text: "Two units have the same barcode." });
    expect((await send(owner, lines, "?save=1&change=1&skipBad=1")).data.saved).toEqual({ fresh: 1, change: 0 });
    await testDb.batch.delete({ where: { id: batch.id } });
  });
  // Bug: each product was saved alone. 19,000 new prices took more than 2 minutes, and 3 minutes is the limit.
  it("new prices for 4,000 products are saved together, with their history", async () => {
    const lines = (price: number) =>
      Array.from({ length: 4000 }, (_, i) => line(`Many ${i}`, "", "box", price, "pill", 10, 1.5));
    expect((await send(owner, lines(20), "?save=1")).data.saved.fresh).toBe(4000);
    const before = await byName("Many 77");
    const from = performance.now();
    expect((await send(owner, lines(21.5), "?save=1&change=1")).data.saved).toEqual({ fresh: 0, change: 4000 });
    expect(performance.now() - from).toBeLessThan(15_000); // before: 28 seconds
    const after = await byName("Many 77");
    expect(after.units.map((u) => Number(u.price))).toEqual([21.5, 1.5]);
    expect(after.searchText).toBe(before.searchText);
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    const h = await testDb.priceChange.findMany({ where: { productId: after.id }, orderBy: { at: "desc" }, take: 1 });
    expect(h.map((x) => [x.unitName, Number(x.oldPrice), Number(x.newPrice)])).toEqual([["box", 20, 21.5]]);
    expect((await send(owner, lines(21.5))).data.check).toMatchObject({ change: 0, unchanged: 4000 });
  });
  it("rights: prices only from people who may set them", async () => {
    expect((await send(cashier, [line("X6", "", "box")])).status).toBe(403);
    expect((await send(stock, [line("X6", "", "box", 5)])).data.check.problems[0].text).toMatch(
      /not allowed to set prices/,
    );
    expect((await send(stock, [line("X6", "", "box")], "?save=1")).data.saved.fresh).toBe(1);
  });
  it("my products and the empty form can be downloaded", async () => {
    for (const path of ["template", "export"]) {
      const get = (t: string) =>
        fetch(`${BASE}/api/v1/products/${path}`, { headers: { authorization: `Bearer ${t}` } });
      const res = await get(stock);
      expect(res.status).toBe(200);
      expect(
        Buffer.from(await res.arrayBuffer())
          .subarray(0, 2)
          .toString(),
      ).toBe("PK");
      expect((await get(cashier)).status).toBe(403);
    }
  });
  it("a wrong file", async () => {
    const res = await fetch(`${BASE}/api/v1/products/import`, {
      method: "POST",
      headers: { authorization: `Bearer ${owner}` },
      body: "hello",
    });
    expect(res.status).toBe(400);
  });
});
