// Excel changes what people type: "15%" becomes 0.15, and "1-2" becomes the 2nd of January. Nobody saw it in our lists.
import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { COLUMNS, DAY_NOT_TEXT, productsXlsx, readProducts, readSheet } from "@/modules/products/excel";
import { readExpiry } from "@/lib/batches";

const make = async (cells: Record<string, { v: ExcelJS.CellValue; as?: string }>) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(Object.keys(cells));
  const row = ws.addRow(Object.values(cells).map((c) => c.v));
  Object.values(cells).forEach((c, i) => c.as && (row.getCell(i + 1).numFmt = c.as));
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const day = (text: string) => new Date(`${text}T00:00:00Z`);
const base = { Name: { v: "Paramol" }, "Unit 1": { v: "box" } };

it('a tax typed as "15%" is 15, not 0.15', async () => {
  for (const [v, as, tax] of [
    [0.15, "0%", 15],
    [0.165, "0.0%", 16.5],
    [0.07, "0.00%", 7],
    [15, undefined, 15],
    [{ formula: "0.1+0.05", result: 0.15 }, "0%", 15],
    [5, '0" %"', 5], // only the sign is shown behind the number
    ["15%", undefined, 15],
    ["16.5 %", "@", 16.5],
  ] as const) {
    const r = await readProducts(await make({ ...base, "Own tax percent": { v: v as ExcelJS.CellValue, as } }), 2);
    expect(r.problems).toEqual([]);
    expect(r.rows[0].product.taxPercent, String(as)).toBe(tax);
  }
});

it('the strength "1%" of a cream stays "1%", and a price is never a percent', async () => {
  const r = await readProducts(await make({ ...base, Strength: { v: 0.01, as: "0%" } }), 2);
  expect(r.rows[0].product.strength).toBe("1%");
  const bad = await readProducts(await make({ ...base, "Price of unit 1": { v: 0.5, as: "0%" } }), 2);
  expect(bad.problems).toMatchObject([{ column: "Price of unit 1", text: "The price must be a number." }]);
});

it("a shelf, a strength or a name that Excel made a date: a clear mistake, not a wrong text in the list", async () => {
  for (const column of ["Name", "Strength", "Shelf place", "Barcode of unit 1"]) {
    const r = await readProducts(await make({ ...base, [column]: { v: day("2027-01-02"), as: "d-mmm" } }), 2);
    expect(r.problems).toEqual([{ row: 2, column, text: DAY_NOT_TEXT }]);
    expect(r.rows).toEqual([]);
  }
  // A real text that looks like a day is fine.
  const r = await readProducts(await make({ ...base, "Shelf place": { v: "2027-01-02" } }), 2);
  expect(r.rows[0].product.shelf).toBe("2027-01-02");
});

it("in our own form these columns are text, so Excel does not change them", async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await productsXlsx([])) as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  for (const label of ["Name", "Strength", "Shelf place", "Unit 1", "Barcode of unit 2"])
    expect(ws.getColumn(COLUMNS.findIndex((c) => c.label === label) + 1).numFmt, label).toBe("@");
  expect(ws.getColumn(COLUMNS.findIndex((c) => c.key === "price1") + 1).numFmt).not.toBe("@");
});

it('an expiry date that Excel shows as "Mar-27" is the last day of March', async () => {
  const read = async (as: string) => {
    const [line] = await readSheet(await make({ Name: { v: "x" }, "Expiry date": { v: day("2027-03-01"), as } }));
    return readExpiry(line.cells.get("expiry date")!);
  };
  expect(await read("mmm-yy")).toBe("2027-03-31");
  expect(await read("mm/yyyy")).toBe("2027-03-31");
  expect(await read("dd/mm/yyyy")).toBe("2027-03-01");
  expect(await read("yyyy-mm-dd")).toBe("2027-03-01");
});
