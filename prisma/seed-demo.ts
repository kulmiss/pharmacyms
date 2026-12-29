// Demo data, only for tests and for trying the system. All names and phones are made up.
// It is a pharmacy in Kenya with 2 branches. Every demo account has the password "demo1234".
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/bcrypt";
import { searchTextOf } from "../src/modules/products/rules";
import { DEMO_PRODUCTS } from "./demo-products";
import { paySupplier, saveOrder, saveSupplier } from "../src/modules/buying/service";
import { saveDelivery } from "../src/modules/stock/deliveries";
import { toCurrentUser } from "../src/lib/auth";
import { saleMoney } from "../src/lib/sale";
import { addRegister } from "../src/modules/sales/registers";
import { receiptNumber } from "../src/modules/sales/rules";
import { addMoneyOut } from "../src/modules/sales/money-out";
import { cancelSale, decide, takeBack } from "../src/modules/sales/returns";
import { saveSale } from "../src/modules/sales/save";
import { closeShift, expectedCash, openShift } from "../src/modules/sales/shifts";
import { dayKey, moveDay, localDayStart } from "../src/lib/dates";
import { baseSeed } from "./seed";

const db = new PrismaClient();
const PASSWORD = "demo1234";
const PIN = "2580"; // owner and managers, to say yes at the counter

const BRANCHES = [
  {
    name: "Main Street",
    address: "12 Main Street, Nairobi",
    phone: "+254700100100",
    hours: "Monday to Saturday 8:00 - 21:00\nSunday 9:00 - 17:00",
    lat: -1.2841,
    lng: 36.8233,
  },
  {
    name: "Garden Road",
    address: "4 Garden Road, Nairobi",
    phone: "+254700100200",
    hours: "Every day 8:00 - 22:00",
    lat: -1.2673,
    lng: 36.8111,
  },
];

const WORKERS: { name: string; phone: string; roles: string[]; branch?: string }[] = [
  { name: "Sam Admin", phone: "+254700000000", roles: ["super_admin"] },
  { name: "Olivia Owner", phone: "+254700000001", roles: ["owner"] },
  { name: "Mark Manager", phone: "+254700000002", roles: ["manager"], branch: "Main Street" },
  { name: "Petra Pharmacist", phone: "+254700000003", roles: ["pharmacist"], branch: "Main Street" },
  { name: "Carl Cashier", phone: "+254700000004", roles: ["cashier"], branch: "Main Street" },
  { name: "Stella Stock", phone: "+254700000005", roles: ["stock_worker"], branch: "Main Street" },
  { name: "Adam Accountant", phone: "+254700000006", roles: ["accountant"] },
  { name: "Grace Manager", phone: "+254700000012", roles: ["manager"], branch: "Garden Road" },
  { name: "Ben Cashier", phone: "+254700000014", roles: ["cashier"], branch: "Garden Road" },
  // One worker with two roles.
  { name: "Tina Two Jobs", phone: "+254700000015", roles: ["cashier", "stock_worker"], branch: "Garden Road" },
];

const SETTINGS = {
  branding: { name: "Demo Pharmacy", slogan: "Your health, our care" },
  pharmacy: {
    setupDone: true,
    country: "KE",
    currency: "KES",
    decimals: 2,
    timeZone: "Africa/Nairobi",
    phoneCode: "+254",
    phoneLength: 9,
    phoneLengthMax: null,
  },
  tax: { on: true, name: "VAT", percent: 15, number: "DEMO-0001", inside: true },
  payments: {
    mobile: [{ id: "demo-mobile", name: "Demo Mobile Money", on: true }],
    bank: [{ id: "demo-bank", name: "Demo Bank", on: true }],
  },
};

async function main() {
  // Demo data in the real system would be a disaster: open accounts with a known password.
  if (process.env.DEMO_MODE !== "true") throw new Error('Demo data is only for tests. Set DEMO_MODE="true" to add it.');
  if (await db.sale.count({ where: { id: { not: { startsWith: "demo-" } } } }))
    throw new Error("This database has real sales. Demo data is not added.");
  await baseSeed();
  for (const [key, value] of Object.entries(SETTINGS))
    await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  const branches = new Map<string, string>();
  for (const b of BRANCHES) {
    const row = await db.branch.upsert({ where: { name: b.name }, create: b, update: b });
    branches.set(b.name, row.id);
  }
  const passwordHash = await hash(PASSWORD, { cost: 10 });
  const pinHash = await hash(PIN, { cost: 10 });
  for (const w of WORKERS) {
    const data = {
      name: w.name,
      branchId: w.branch ? branches.get(w.branch) : null,
      passwordHash,
      pinHash: w.roles.some((r) => ["owner", "manager"].includes(r)) ? pinHash : null,
      active: true,
    };
    const roles = w.roles.map((key) => ({ key }));
    await db.user.upsert({
      where: { phone: w.phone },
      create: { ...data, phone: w.phone, roles: { connect: roles } },
      update: { ...data, roles: { set: roles } },
    });
  }
  await addProducts();
  await addStock();
  await addBuying();
  await addSales();
  console.log(`Demo data is ready. Every account has the password "${PASSWORD}".`);
}

/** The demo products. A second run changes nothing. */
async function addProducts() {
  for (const p of DEMO_PRODUCTS) {
    const boxes = {
      kind: p.kind ?? "MEDICINE",
      name: p.name,
      generic: p.generic ?? "",
      strength: p.strength ?? "",
      form: p.form ?? "",
      brand: p.maker === "Softy" ? "Softy" : "",
      groupName: p.group,
      maker: p.maker ?? "",
      shelf: p.shelf,
      needsPaper: p.paper ?? false,
      taxPercent: p.tax ?? null,
      lowStock: p.low ?? 0,
    };
    if (await db.product.findFirst({ where: { name: p.name, strength: boxes.strength }, select: { id: true } }))
      continue;
    await db.product.create({
      data: {
        ...boxes,
        searchText: searchTextOf(boxes),
        units: { create: p.units.map(([name, size, price, sell = true]) => ({ name, size, price, sell })) },
        prices: {
          create: p.units
            .filter((u) => u[2])
            .map(([unitName, , newPrice]) => ({ unitName, newPrice, userName: "Demo data" })),
        },
      },
    });
  }
}

/** Suppliers, one order on the way, and bills: paid, open and too late. */
async function addBuying() {
  if (await db.supplier.count()) return;
  const owner = await db.user.findUniqueOrThrow({
    where: { phone: "+254700000001" },
    include: { roles: true, branch: true },
  });
  const user = toCurrentUser(owner, SETTINGS.pharmacy.timeZone);
  const main = await db.branch.findFirstOrThrow({ where: { name: "Main Street" } });
  const today = dayKey(new Date(), user.timeZone);
  const add = (name: string, phone: string, address: string, taxNumber: string) =>
    saveSupplier(user, { name, phone, address, taxNumber, email: "", note: "" });
  const [med, health] = [
    await add("Demo Med Supply", "+254 700 100 200", "12 Harbour Road", "TAX-001122"),
    await add("Good Health Trade", "+254 700 100 300", "7 Market Street", "TAX-003344"),
  ];
  const products = await db.product.findMany({
    where: { kind: "MEDICINE", active: true, units: { some: { price: { gt: 0 } } } },
    include: { units: { orderBy: { size: "desc" } } },
    orderBy: { name: "asc" },
    take: 12,
  });
  const cost = (i: number, up = 1) => Math.round(Number(products[i].units[0].price) * 0.6 * up);
  const deliver = (supplierId: string, ids: number[], billNo: string, due: number, up = 1) =>
    saveDelivery(user, {
      branchId: main.id,
      kind: "BUY",
      supplierId,
      orderId: null,
      billNo,
      dueDate: moveDay(today, due),
      note: "",
      lines: ids.map((i) => ({
        productId: products[i].id,
        unitSize: products[i].units[0].size,
        qty: 4,
        cost: cost(i, up),
        batchNo: `D${billNo}${i}`,
        expiry: moveDay(today, 420 + i * 20),
        noExpiry: false,
      })),
    });
  await deliver(med.id, [0, 1, 2], "MS-2041", -6);
  const second = await deliver(med.id, [3, 4], "MS-2077", 24, 1.08);
  await deliver(health.id, [5, 6, 7], "GH-118", 10);
  await paySupplier(user, med.id, {
    deliveryId: second.id,
    amount: 500,
    kind: "CASH",
    placeId: "",
    number: "",
    note: "",
    more: false,
  });
  await saveOrder(user, {
    branchId: main.id,
    supplierId: health.id,
    note: "",
    lines: [8, 9, 10].map((i) => ({
      productId: products[i].id,
      unitSize: products[i].units[0].size,
      qty: 6,
      cost: cost(i),
    })),
  });
}

/** Two weeks of sales in both branches, so the lists and reports show something. */
async function addSales() {
  if (await db.sale.count()) return;
  const today = dayKey(new Date(), SETTINGS.pharmacy.timeZone);
  const owner = await db.user.findUniqueOrThrow({
    where: { phone: "+254700000001" },
    include: { roles: true, branch: true },
  });
  for (const [, phone, each] of [
    ["Main Street", "+254700000004", 7],
    ["Garden Road", "+254700000014", 4],
  ] as const) {
    const u = await db.user.findUniqueOrThrow({ where: { phone }, include: { roles: true, branch: true } });
    const worker = toCurrentUser(u, SETTINGS.pharmacy.timeZone);
    const { register } = await addRegister(worker, null, "Counter 1");
    // Only products with a lot in stock. The example "Painex" keeps its 345 pills.
    const all = await db.product.findMany({
      where: { active: true, name: { not: "Painex" }, needsPaper: false },
      include: { units: { orderBy: { size: "asc" } }, batches: { where: { branchId: register.branchId } } },
      orderBy: { name: "asc" },
    });
    const products = all.filter(
      (p) =>
        p.batches.reduce((n, b) => n + (b.expiry && dayKey(b.expiry, "UTC") < today ? 0 : b.qty), 0) >=
        120 * (p.units.find((u) => u.sell && Number(u.price) > 0)?.size ?? Infinity),
    );
    let no = 0;
    for (let day = 14; day >= 1; day--) {
      // 9:00 at the pharmacy. With the days of UTC, "yesterday" was empty every night from 0:00 to 3:00.
      const start = localDayStart(moveDay(today, -day), SETTINGS.pharmacy.timeZone).getTime() + 9 * 36e5;
      const at = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
      const shiftId = `demo-${register.letter}-shift-${day}`;
      const who = { id: worker.id, token: "" };
      await openShift(register, worker, { id: shiftId, at: at(0), worker: who, openCash: 1000 });
      for (let i = 0; i < each; i++) {
        no++;
        const lines = Array.from({ length: 1 + (no % 3) }, (_, k) => products[(no * 5 + k * 3) % products.length])
          .filter((p, k, l) => l.indexOf(p) === k)
          .map((p, k) => {
            const unit = p.units.find((x) => x.sell && Number(x.price) > 0)!;
            return {
              productId: p.id,
              unitSize: unit.size,
              unitName: unit.name,
              name: p.name,
              qty: 1 + ((no + k) % 2),
              price: Number(unit.price),
              taxPercent: Number(p.taxPercent ?? SETTINGS.tax.percent),
              expiredOk: false,
            };
          });
        const { total } = saleMoney(lines, 0, true, 2);
        const kind = (["CASH", "CASH", "MOBILE", "CASH", "BANK"] as const)[no % 5];
        const place = kind === "CASH" ? null : SETTINGS.payments[kind === "BANK" ? "bank" : "mobile"][0];
        await saveSale(register, worker, {
          id: `demo-${register.letter}-${no}`,
          number: receiptNumber(register.letter, no),
          shiftId,
          at: at(30 + i * 60),
          worker: who,
          offline: false,
          lines,
          discount: 0,
          discountWhy: "",
          tax: { name: "VAT", inside: true },
          total,
          payments: [
            {
              kind,
              placeId: place?.id ?? "",
              name: place?.name ?? "",
              amount: total,
              given: kind === "CASH" ? Math.ceil(total / 50) * 50 : 0,
              number: place ? `DEMO${1000 + no}` : "",
            },
          ],
        });
      }
      const boss = toCurrentUser(owner, SETTINGS.pharmacy.timeZone);
      if (day % 3 === 0) {
        const cost = {
          kind: "COST",
          amount: 150,
          reason: "Tea and sugar",
          branchId: register.branchId,
          shiftId,
        } as const;
        const { id } = await addMoneyOut(boss, cost);
        await db.moneyOut.update({ where: { id }, data: { at: at(300) } });
      }
      if ([2, 4, 6].includes(day)) {
        // One piece of the last sale comes back. The older ones are decided already.
        const saleId = `demo-${register.letter}-${no}`;
        const line = await db.saleLine.findFirstOrThrow({ where: { saleId } });
        await takeBack(boss, saleId, {
          reason: day < 6 ? "Bought the wrong size" : "The pack was open",
          lines: [{ lineId: line.id, qty: line.unitSize }],
          cash: false,
          shiftId,
        });
        const r = await db.saleReturn.findFirstOrThrow({ where: { saleId }, include: { lines: true } });
        if (day > 2) await decide(boss, r.lines[0].id, day < 6 ? "BACK" : "GONE");
        await db.saleReturn.update({ where: { id: r.id }, data: { at: at(500) } });
      }
      if (day === 5) await cancelSale(boss, `demo-${register.letter}-${no}`, { reason: "Typed two times" });
      const { expected } = await expectedCash(db, shiftId);
      await closeShift(register, worker, {
        id: shiftId,
        at: at(600),
        worker: who,
        countedCash: expected - (day % 5 === 0 ? 20 : 0),
        note: "",
      });
    }
  }
}

/** The first stock of both branches: different expiry dates, some expired, some low. */
async function addStock() {
  if (await db.batch.count()) return;
  const owner = await db.user.findUniqueOrThrow({
    where: { phone: "+254700000001" },
    include: { roles: true, branch: true },
  });
  const user = toCurrentUser(owner, SETTINGS.pharmacy.timeZone);
  const products = await db.product.findMany({
    include: { units: { orderBy: { size: "desc" } } },
    orderBy: { name: "asc" },
  });
  const today = dayKey(new Date(), user.timeZone);
  const DAYS = [400, 240, 75, 500, 45, 300, 20, 700, -12, 360];
  for (const [b, branch] of (await db.branch.findMany({ orderBy: { name: "desc" } })).entries()) {
    const lines = products.flatMap((p, i) => {
      if ((i + b) % 9 === 8) return []; // not in this branch
      const big = p.units[0];
      const price = Number(big.price) || Number(p.units[1]?.price ?? 1) * 10;
      const line = (qty: number, unitSize: number, days: number, no: number) => ({
        productId: p.id,
        unitSize,
        qty,
        cost: Math.round(((price * 0.6) / big.size) * unitSize * 1000) / 1000,
        batchNo: `B${String(1000 + i * 10 + b * 5 + no)}`,
        expiry: ["COSMETIC", "MEDICINE", "BABY"].includes(p.kind) ? moveDay(today, days) : null,
        noExpiry: false,
      });
      // The example of the plan: 345 pills = 3 boxes, 4 strips, 5 pills.
      if (p.name === "Painex" && !b) return [line(3, 100, 400, 1), line(45, 1, 75, 2)];
      return [line((i % 4) + 1, big.size, DAYS[(i + b) % 10], 1), ...(i % 3 ? [] : [line(2, big.size, 550, 2)])];
    });
    await saveDelivery(user, {
      branchId: branch.id,
      kind: "START",
      supplierId: null,
      orderId: null,
      billNo: "",
      dueDate: null,
      note: "Demo data",
      lines,
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
