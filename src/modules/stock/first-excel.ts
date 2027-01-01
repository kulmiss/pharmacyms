// The first stock of a new pharmacy, with Excel: get a file with all products, count, fill in, bring it back.
import { fail } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { readExpiry } from "@/lib/batches";
import { db } from "@/lib/db";
import { excelFile } from "@/lib/excel-file";
import { breathe, inTurn } from "@/lib/lines";
import { typedNumber } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { bigFirst } from "@/lib/units";
import { DAY_NOT_TEXT, readSheet, type RowProblem } from "@/modules/products/excel";
import { fullName, MAX_UNITS, plain } from "@/modules/products/rules";
import { saveDelivery, type DeliveryData } from "./deliveries";

const NUMBERS = Array.from({ length: MAX_UNITS }, (_, i) => i + 1);
const COLUMNS = [
  "Product code",
  "Name",
  ...NUMBERS.flatMap((n) => [`Unit ${n}`, `Number of unit ${n}`]),
  "Batch number",
  "Expiry date",
  "Buying price of unit 1",
];

export const firstStockForm = () => inTurn(makeForm);

async function makeForm() {
  const products = await db.product.findMany({
    where: { active: true },
    include: { units: true },
    orderBy: [{ shelf: "asc" }, { name: "asc" }],
  });
  return excelFile(async (wb) => {
    const ws = wb.addWorksheet("First stock", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
    COLUMNS.forEach((name, i) => (ws.getColumn(i + 1).width = name === "Name" ? 36 : 14));
    for (const name of ["Batch number", "Expiry date"]) ws.getColumn(COLUMNS.indexOf(name) + 1).numFmt = "@";
    const head = ws.addRow(COLUMNS);
    head.height = 32;
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      c.alignment = { wrapText: true, vertical: "middle" };
    });
    head.commit();
    for (const [i, p] of products.entries()) {
      if (i % 100 === 0) await breathe();
      const units = bigFirst(p.units);
      ws.addRow([p.id, fullName(p), ...NUMBERS.flatMap((n) => [units[n - 1]?.name ?? "", ""]), "", "", ""]).commit();
    }
    ws.commit();
    const help = wb.addWorksheet("How to fill in");
    help.getColumn(1).width = 110;
    for (const line of [
      "Type how many you counted. Example: 3 boxes, 2 strips and 4 pills = 3, 2 and 4.",
      "Leave a line empty when you do not have the product.",
      "Expiry date: type it like 03/2027. That means the last day of March 2027.",
      "Two batches of one product? Copy the line, so each batch has its own line.",
      "Buying price of unit 1: what you paid for one of the biggest unit, like one box.",
      "Do not change the product code.",
    ])
      help.addRow([line]).commit();
    help.commit();
  });
}

async function read(file: Buffer) {
  const heads: string[] = [];
  const lines = await readSheet(file, heads);
  const { calendar, pharmacy } = await getSettings();
  const col = (name: string) => plain(name);
  if (lines[0] && !lines[0].cells.has(col("Product code")))
    fail(400, 'The column "Product code" is not in the file. Please use the file from this page.');
  // "Number 1" instead of "Number of unit 1": then every product looked like it is not there.
  const known = COLUMNS.map(col);
  const wrong = heads.find((h) => h && !known.includes(col(h)) && lines.some((l) => l.cells.get(col(h))));
  if (wrong)
    fail(
      400,
      `The system does not know the column "${wrong.slice(0, 60)}". Please take it out, or give it the same name as in the file from this page.`,
    );
  const products = new Map(
    (await db.product.findMany({ include: { units: true } })).map((p) => [p.id, { ...p, units: bigFirst(p.units) }]),
  );
  const problems: RowProblem[] = [];
  const out: DeliveryData["lines"] = [];
  for (const { row, cells, days } of lines) {
    const get = (name: string) => cells.get(col(name)) ?? "";
    const count = problems.length;
    const bad = (column: string, text: string) => problems.push({ row, column, text });
    const numbers = NUMBERS.map((n) => get(`Number of unit ${n}`));
    if (!numbers.some(Boolean)) continue; // not in stock
    const p = products.get(get("Product code"));
    if (!p) {
      bad("Product code", "This product is not in the system.");
      continue;
    }
    let qty = 0;
    numbers.forEach((text, i) => {
      const n = typedNumber(text);
      if (n === null) return;
      if (!Number.isInteger(n) || n < 0) return bad(`Number of unit ${i + 1}`, "Please type a whole number.");
      if (!p.units[i]) return n ? bad(`Number of unit ${i + 1}`, `This product has no unit ${i + 1}.`) : undefined;
      qty += n * p.units[i].size;
    });
    // "0" is the same as empty. Before, a list with a 0 for each product that is not there was full of mistakes.
    if (!qty && problems.length === count) continue;
    if (days.has(col("Batch number"))) bad("Batch number", DAY_NOT_TEXT);
    const expiry = readExpiry(get("Expiry date"), calendar);
    if (expiry === "wrong") bad("Expiry date", "Please type it like 03/2027.");
    if (!expiry && p.kind === "MEDICINE") bad("Expiry date", "Please type the expiry date.");
    const price = typedNumber(get("Buying price of unit 1"), pharmacy.decimals);
    if (price === null) bad("Buying price of unit 1", "Please type the buying price. Type 0 when you do not know it.");
    else if (Number.isNaN(price) || price < 0) bad("Buying price of unit 1", "Please type a clear number.");
    if (problems.length > count) continue;
    // In the biggest unit that fits: "12 boxes for 2.50", not "12,000 pills for 0.003". Else nobody could correct it.
    const { size } = p.units.find((u) => qty % u.size === 0)!;
    out.push({
      productId: p.id,
      unitSize: size,
      qty: qty / size,
      cost: Math.round((price! / p.units[0].size) * size * 1000) / 1000,
      baseCost: Math.round((price! / p.units[0].size) * 1e6) / 1e6,
      batchNo: get("Batch number").slice(0, 60),
      expiry: expiry as string | null,
      noExpiry: !expiry,
    });
  }
  return { problems, lines: out };
}

export async function checkFirstStock(file: Buffer) {
  const r = await read(file);
  return {
    lines: r.lines.length,
    products: new Set(r.lines.map((l) => l.productId)).size,
    value: r.lines.reduce((n, l) => n + l.qty * l.unitSize * (l.baseCost ?? 0), 0),
    problems: r.problems.slice(0, 500),
  };
}

export async function saveFirstStock(user: CurrentUser, branchId: string, file: Buffer) {
  const r = await read(file);
  if (r.problems.length) fail(400, "This file has mistakes. Please correct them first.");
  if (!r.lines.length) fail(400, "There are no numbers in this file.");
  const already = await db.delivery.findFirst({
    where: { branchId, kind: "START", note: "Excel" },
    select: { number: true },
  });
  if (already)
    fail(
      409,
      `This branch has its first stock from Excel already (number ${already.number}). Use Receive products or a stock count.`,
    );
  return saveDelivery(user, {
    branchId,
    kind: "START",
    supplierId: null,
    orderId: null,
    billNo: "",
    dueDate: null,
    note: "Excel",
    lines: r.lines,
  });
}
