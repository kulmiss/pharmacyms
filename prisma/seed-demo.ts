// Demo data, only for tests and for trying the system. All names and phones are made up.
// It is a pharmacy in Kenya with 2 branches. Every demo account has the password "demo1234".
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/bcrypt";
import { searchTextOf } from "../src/modules/products/rules";
import { DEMO_PRODUCTS } from "./demo-products";
import { baseSeed } from "./seed";

const db = new PrismaClient();
const PASSWORD = "demo1234";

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
  if (await db.sale.count({ where: { number: { not: { startsWith: "DEMO" } } } }))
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
  for (const w of WORKERS) {
    const data = {
      name: w.name,
      branchId: w.branch ? branches.get(w.branch) : null,
      passwordHash,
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

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
