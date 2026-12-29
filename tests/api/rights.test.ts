// Every address of the API, with every role: no login = 401, no right = 403, another branch = no.
// The list is read from the code, so a new address is tested by itself.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ONLY_SUPER_ADMIN, READY_ROLES } from "../../src/lib/permissions";
import { call, login, PHONES } from "./helpers";
import { testDb } from "./db";
import { openBox, sellLines } from "./shift";

type Address = { method: string; path: string; perm: string[] | null; open: boolean };
const root = "src/app/api";
const ADDRESSES: Address[] = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith("route.ts"))
  .flatMap((f) => {
    const text = readFileSync(join(root, f), "utf8");
    return [...text.matchAll(/export const (GET|POST|PUT|PATCH|DELETE) = route\(\s*\{([^}]*)\}/g)].map((m) => {
      const perm = /perm:\s*(\[[^\]]*\]|"[^"]+"|ONLY_SUPER_ADMIN)/.exec(m[2])?.[1];
      return {
        method: m[1],
        path: `/${f.replace(/\\/g, "/").replace("v1/", "").replace("/route.ts", "")}`,
        perm: !perm
          ? null
          : perm === "ONLY_SUPER_ADMIN"
            ? [ONLY_SUPER_ADMIN]
            : [...perm.matchAll(/"([^"]+)"/g)].map((x) => x[1]),
        open: /public:\s*true/.test(m[2]),
      };
    });
  });
const real = (path: string, id = "nothing") => path.replace("[id]", id).replace("[type]", "sales_day");
const WORKERS: Record<string, string> = {
  owner: PHONES.owner,
  manager: PHONES.manager,
  pharmacist: PHONES.pharmacist,
  cashier: PHONES.cashier,
  stock_worker: PHONES.stock,
  accountant: PHONES.accountant,
};

describe("rights", () => {
  it("the list of addresses is complete", () => {
    expect(ADDRESSES.length).toBeGreaterThan(130);
  });

  it("nobody gets anything without a login", async () => {
    const wrong: string[] = [];
    for (const a of ADDRESSES.filter((x) => !x.open)) {
      const r = await call(null, a.method, real(a.path), a.method === "GET" ? undefined : {});
      if (r.status !== 401) wrong.push(`${a.method} ${a.path}: ${r.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each(Object.keys(WORKERS))("%s: every address without the right says no", async (key) => {
    const role = READY_ROLES.find((r) => r.key === key)!;
    const token = await login(WORKERS[key]);
    const closed = ADDRESSES.filter((a) => a.perm && !a.perm.some((p) => role.permissions.includes(p)));
    expect(closed.length).toBeGreaterThan(5);
    const wrong: string[] = [];
    for (const a of closed) {
      const r = await call(token, a.method, real(a.path), a.method === "GET" ? undefined : {});
      if (r.status !== 403) wrong.push(`${a.method} ${a.path}: ${r.status}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("one branch can not see the other one", () => {
  let mine: Record<string, string | undefined> = {};
  beforeAll(async () => {
    const box = await openBox();
    const p = await testDb.product.findFirstOrThrow({
      where: {
        batches: { some: { qty: { gt: 50 }, expiry: { gt: new Date("2027-06-01") } } },
        active: true,
      },
      include: { units: true },
    });
    const small = p.units.find((u) => u.size === 1)!;
    const tax = Number(p.taxPercent ?? 15);
    const sale = await sellLines(box, [
      { productId: p.id, unitSize: 1, qty: 1, price: Number(small.price), taxPercent: tax },
    ]).catch(() => undefined);
    const main = await testDb.branch.findFirstOrThrow({ where: { name: "Main Street" } });
    const at = { where: { branchId: main.id }, select: { id: true } };
    mine = {
      "/shifts/[id]": box.id,
      "/sales/[id]": sale ?? (await testDb.sale.findFirst(at))?.id,
      "/sales/[id]/return": sale ?? (await testDb.sale.findFirst(at))?.id,
      "/sales/[id]/cancel": sale ?? (await testDb.sale.findFirst(at))?.id,
      "/sales/[id]/seen": sale ?? (await testDb.sale.findFirst(at))?.id,
      "/deliveries/[id]": (await testDb.delivery.findFirst(at))?.id,
      "/orders/[id]": (await testDb.purchaseOrder.findFirst(at))?.id,
      "/orders/[id]/pdf": (await testDb.purchaseOrder.findFirst(at))?.id,
      "/orders/[id]/stop": (await testDb.purchaseOrder.findFirst(at))?.id,
      "/stock/counts/[id]": (await testDb.stockCount.findFirst(at))?.id,
      "/stock/counts/[id]/lines": (await testDb.stockCount.findFirst(at))?.id,
      "/stock/counts/[id]/send": (await testDb.stockCount.findFirst(at))?.id,
      "/stock/counts/[id]/decide": (await testDb.stockCount.findFirst(at))?.id,
      "/stock/batches/[id]": (await testDb.batch.findFirst(at))?.id,
      "/money-out/[id]": (await testDb.moneyOut.findFirst(at))?.id,
      "/returns/[id]": (
        await testDb.saleReturnLine.findFirst({ where: { ret: { branchId: main.id } }, select: { id: true } })
      )?.id,
    };
  });

  it("a manager of Garden Road can not open or change things of Main Street", async () => {
    const other = await login(PHONES.otherManager);
    const wrong: string[] = [];
    let tested = 0;
    for (const [path, id] of Object.entries(mine)) {
      if (!id) continue;
      for (const a of ADDRESSES.filter((x) => x.path === path)) {
        const bodies =
          a.method === "GET"
            ? [undefined]
            : [{}, { reason: "test reason", state: "GONE", yes: true, ok: true, lines: [] }];
        for (const b of bodies) {
          const r = await call(other, a.method, real(path, id), b);
          tested++;
          if (r.status < 400 || r.status >= 500) wrong.push(`${a.method} ${path}: ${r.status}`);
          if (a.method === "GET" && ![403, 404].includes(r.status)) wrong.push(`${a.method} ${path}: ${r.status}`);
        }
      }
    }
    expect(tested).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
  });

  it("a list never has things of another branch, also when that branch is asked for", async () => {
    const other = await login(PHONES.otherManager);
    const main = await testDb.branch.findFirstOrThrow({ where: { name: "Main Street" } });
    const wrong: string[] = [];
    for (const a of ADDRESSES.filter((x) => x.method === "GET" && !x.path.includes("[id]") && !x.open)) {
      if (a.path === "/branches" || a.path === "/transfers") continue; // names of all branches; both sides see a transfer
      const r = await call(other, "GET", `${real(a.path)}?page=1&take=100&branchId=${main.id}`);
      if (r.status === 200 && JSON.stringify(r.data).includes(`"branchId":"${main.id}"`)) wrong.push(a.path);
    }
    expect(wrong).toEqual([]);
  });
});

/** Every number about buying prices or profit in an answer. */
function costs(x: unknown, at = ""): string[] {
  if (Array.isArray(x)) return x.flatMap((v) => costs(v, `${at}[]`));
  if (!x || typeof x !== "object") return [];
  return Object.entries(x).flatMap(([k, v]) =>
    /cost|profit|margin|^value$/i.test(k) && v !== null && typeof v !== "object" && typeof v !== "boolean"
      ? [`${at}.${k}`]
      : costs(v, `${at}.${k}`),
  );
}

describe("buying prices and profit", () => {
  it.each(["pharmacist", "cashier", "stock_worker"])("%s never gets them", async (key) => {
    const token = await login(WORKERS[key]);
    const main = await testDb.branch.findFirstOrThrow({ where: { name: "Main Street" } });
    const at = { where: { branchId: main.id }, select: { id: true } };
    const ids: Record<string, string | undefined> = {
      "/products/[id]": (await testDb.product.findFirst({ where: { batches: { some: {} } } }))?.id,
      "/stock/product/[id]": (await testDb.product.findFirst({ where: { batches: { some: {} } } }))?.id,
      "/sales/[id]": (await testDb.sale.findFirst({ ...at, orderBy: { at: "desc" } }))?.id,
      "/sales/[id]/return": (await testDb.sale.findFirst({ ...at, orderBy: { at: "desc" } }))?.id,
      "/deliveries/[id]": (await testDb.delivery.findFirst(at))?.id,
      "/orders/[id]": (await testDb.purchaseOrder.findFirst(at))?.id,
      "/transfers/[id]": (await testDb.transfer.findFirst({ where: { fromBranchId: main.id } }))?.id,
      "/stock/counts/[id]": (await testDb.stockCount.findFirst(at))?.id,
      "/suppliers/[id]": (await testDb.supplier.findFirst())?.id,
    };
    const found: string[] = [];
    let read = 0;
    for (const a of ADDRESSES.filter((x) => x.method === "GET" && !x.open)) {
      if (a.path.includes("[id]") && !ids[a.path]) continue;
      const r = await call(token, "GET", `${real(a.path, ids[a.path])}?page=1&take=50`);
      if (r.status !== 200) continue;
      read++;
      found.push(...costs(r.data).map((c) => `${a.path} ${c}`));
    }
    expect(read).toBeGreaterThan(8);
    expect([...new Set(found)]).toEqual([]);
  });
});

describe("strange input", () => {
  // Some odd names are fine for the server, for example of a branch. Nobody works there, so they can go again.
  afterAll(() => testDb.branch.deleteMany({ where: { name: { contains: "OR 1=1 --" } } }));
  it("never breaks the server: always a clear answer, never an error 500", async () => {
    const token = await login(PHONES.owner);
    const odd = "\u0000' OR 1=1 -- <b>\u202e😀";
    const keys = [
      "id",
      "name",
      "amount",
      "qty",
      "reason",
      "lines",
      "branchId",
      "productId",
      "supplierId",
      "units",
      "type",
    ];
    const bodies: unknown[] = [
      undefined,
      "{ not json",
      "null",
      [],
      [null],
      ...[null, odd, -1, 1e308, {}, [], [{}], true].map((v) => Object.fromEntries(keys.map((k) => [k, v]))),
    ];
    const wrong: string[] = [];
    for (const a of ADDRESSES.filter((x) => !x.open && !x.path.startsWith("/system"))) {
      for (const id of ["nothing", encodeURIComponent(odd)]) {
        if (a.method === "GET") {
          const q =
            "page=-1&take=x&q=%00&from=2026-99-99&to=x&branchId=%00&sort=x&dir=x&open=x&days=1e9&since=x&format=x";
          const r = await call(token, "GET", `${real(a.path, id)}?${q}`);
          if (r.status === 500) wrong.push(`GET ${a.path}: ${JSON.stringify(r.data)}`);
          continue;
        }
        for (const b of bodies) {
          const r = await call(token, a.method, real(a.path, id), b);
          if (r.status === 500) wrong.push(`${a.method} ${a.path} ${JSON.stringify(b)?.slice(0, 60)}`);
        }
        if (!a.path.includes("[id]")) break;
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);
});
