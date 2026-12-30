import ExcelJS from "exceljs";
import { join } from "path";
import type { Prisma } from "@prisma/client";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { breathe } from "@/lib/lines";
import { formatStock } from "@/lib/units";

// The folder excel/ in the full backup file: simple lists that a person can open and read without the system.

type Cell = string | number | null | undefined;
type Column = { label: string; width: number; money?: boolean };
const PAGE = 500;
/** Excel has 1,048,576 lines on one page. With one more, it says that the file is damaged. The rest goes on page 2. */
const SHEET = 1_000_000;
/** And 32,767 letters in one box. */
const LONG = 32_000;

/** The last line of the page before. */
type Last = { id: string; at?: Date };

/** Writes one list, page by page: a list with 100,000 rows never has to fit in the memory. */
export async function writeList<T extends Last>(
  file: string,
  title: string,
  columns: Column[],
  page: (last: Last | undefined) => Promise<T[]>,
  row: (r: T) => Cell[],
  most = SHEET,
) {
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file, useStyles: true });
  const newSheet = (name: string) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.width;
      if (c.money) col.numFmt = "#,##0.00#";
    });
    const head = ws.addRow(columns.map((c) => c.label));
    head.font = { bold: true };
    head.commit();
    return ws;
  };
  let ws = newSheet(title);
  let n = 0;
  for (let last: Last | undefined; ;) {
    const rows = await page(last);
    for (const r of rows) {
      if (n && n % most === 0) {
        ws.commit();
        ws = newSheet(`${title} ${n / most + 1}`);
      }
      n++;
      ws.addRow(row(r).map((c) => (typeof c === "string" && c.length > LONG ? `${c.slice(0, LONG)}...` : c))).commit();
    }
    await breathe();
    if (rows.length < PAGE) break;
    last = rows[rows.length - 1];
  }
  ws.commit();
  await wb.commit();
}

const from = (last: Last | undefined) => ({
  take: PAGE,
  orderBy: { id: "asc" as const },
  ...(last ? { cursor: { id: last.id }, skip: 1 } : {}),
});
const money = (d: Prisma.Decimal) => Number(d);

/** products, stock, sales and payments. Times are in the time zone of the person who asked. */
export async function writeExcelLists(dir: string, timeZone: string) {
  const when = (d: Date | null) => (d ? formatDate(d, { timeZone, time: true }) : "");
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const file = (name: string) => join(/*turbopackIgnore: true*/ dir, `${name}.xlsx`);
  const branches = new Map((await db.branch.findMany({ select: { id: true, name: true } })).map((b) => [b.id, b.name]));
  await writeList(
    file("products"),
    "Products",
    [
      { label: "Name", width: 34 },
      { label: "General medicine name", width: 26 },
      { label: "Brand", width: 18 },
      { label: "Strength", width: 12 },
      { label: "Form", width: 14 },
      { label: "Group", width: 20 },
      { label: "Maker", width: 20 },
      { label: "Shelf", width: 10 },
      { label: "Prices", width: 50 },
      { label: "Used", width: 8 },
    ],
    (after) => db.product.findMany({ ...from(after), include: { units: { orderBy: { size: "desc" } } } }),
    (p) => [
      p.name,
      p.generic,
      p.brand,
      p.strength,
      p.form,
      p.groupName,
      p.maker,
      p.shelf,
      p.units.map((u) => `${u.name} (${u.size}): ${money(u.price)}`).join(", "),
      p.active ? "Yes" : "No",
    ],
  );
  await writeList(
    file("stock"),
    "Stock",
    [
      { label: "Branch", width: 22 },
      { label: "Product", width: 34 },
      { label: "Batch number", width: 18 },
      { label: "Expiry date", width: 14 },
      { label: "In stock", width: 30 },
      { label: "In the smallest unit", width: 20 },
      { label: "Buying value", width: 16, money: true },
    ],
    (after) =>
      db.batch.findMany({
        ...from(after),
        where: { qty: { not: 0 } },
        include: { product: { select: { name: true, strength: true, units: true } } },
      }),
    (b) => [
      branches.get(b.branchId) ?? "",
      [b.product.name, b.product.strength].filter(Boolean).join(" "),
      b.batchNo,
      day(b.expiry),
      formatStock(b.qty, b.product.units),
      b.qty,
      Number(b.cost) * b.qty,
    ],
  );
  await writeList(
    file("sales"),
    "Sales",
    [
      { label: "Receipt", width: 14 },
      { label: "Time", width: 20 },
      { label: "Branch", width: 22 },
      { label: "Worker", width: 22 },
      { label: "Products", width: 60 },
      { label: "Discount", width: 12, money: true },
      { label: "Tax", width: 12, money: true },
      { label: "Total", width: 14, money: true },
      { label: "Money", width: 8 },
      { label: "Paid with", width: 34 },
      { label: "Status", width: 12 },
    ],
    // By time. The id of a sale is a random text, so with it the list had no order at all.
    (last) =>
      db.sale.findMany({
        take: PAGE,
        orderBy: [{ at: "asc" }, { id: "asc" }],
        where: last && { at: { gte: last.at }, NOT: { at: last.at, id: { lte: last.id } } },
        include: { lines: { orderBy: { pos: "asc" } }, payments: true },
      }),
    (s) => [
      s.number,
      when(s.at),
      branches.get(s.branchId) ?? "",
      s.userName,
      s.lines.map((l) => `${l.qty} ${l.unitName} ${l.name}`).join(", "),
      money(s.discount),
      money(s.tax),
      money(s.total),
      s.currency,
      s.payments.map((p) => `${p.name}: ${money(p.amount)}${p.number ? ` (${p.number})` : ""}`).join(", "),
      s.status === "CANCELLED" ? "Cancelled" : "Done",
    ],
  );
}
