// The rules of products, and reading them from Excel.
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { COLUMNS, productsXlsx, readProducts, unpackedSize, type ExportProduct } from "@/modules/products/excel";
import { fullName, priceProblem, ProductFields, sameKey, searchTextOf } from "@/modules/products/rules";
import { cheaper, fromUnitBoxes, toUnitBoxes, withoutUnit, type UnitBox } from "@/modules/products/ui/units-box";

const box = (name: string, has: string, price = "", more: Partial<UnitBox> = {}): UnitBox => ({
  name,
  has,
  price,
  sell: true,
  barcode: "",
  ...more,
});

describe("units in the form", () => {
  it("1 box = 10 strips, 1 strip = 10 pills: a box has 100", () => {
    const r = fromUnitBoxes([box("box", "10", "100"), box("strip", "10", "11"), box("pill", "", "1.20")], 2);
    expect(r).toMatchObject({
      units: [
        { name: "box", size: 100, price: 100 },
        { name: "strip", size: 10, price: 11 },
        { name: "pill", size: 1, price: 1.2 },
      ],
    });
  });
  // Bug: without the strip, a box of 100 pills became a box of 10 pills.
  // Bug: "1 box costs 115, but 100 pills cost 115": 100 * 1.15 is 114.99999999999999 for a computer.
  it("a big unit with the same price as its parts is no typing mistake", () => {
    const warn = (big: string, small: string) => {
      const r = fromUnitBoxes([box("box", "100", big), box("pill", "", small)], 2);
      return "units" in r ? cheaper(r.units).length : r.wrong;
    };
    expect(warn("115", "1.15")).toBe(0);
    expect(warn("115.01", "1.15")).toBe(1);
  });
  it("a unit that is taken away does not change the size of the others", () => {
    const boxes = [box("box", "10", "100"), box("strip", "10", "11"), box("pill", "", "1.20")];
    const sizes = (i: number) => {
      const r = fromUnitBoxes(withoutUnit(boxes, i), 2);
      return "units" in r ? r.units.map((u) => [u.name, u.size]) : r.wrong;
    };
    expect(sizes(1)).toEqual([
      ["box", 100],
      ["pill", 1],
    ]);
    expect(sizes(0)).toEqual([
      ["strip", 10],
      ["pill", 1],
    ]);
    expect(sizes(2)).toEqual([
      ["box", 10],
      ["strip", 1],
    ]);
  });
  it("there and back gives the same boxes", () => {
    const boxes = [box("box", "3", "270"), box("strip", "28", "95"), box("pill", "", "")];
    const r = fromUnitBoxes(boxes, 2) as {
      units: { name: string; size: number; price: number; sell: boolean; barcode: string | null }[];
    };
    expect(toUnitBoxes(r.units.map((u, i) => ({ ...u, id: `u${i}` })))).toEqual(
      boxes.map((b, i) => ({ ...b, id: `u${i}` })),
    );
  });
  it("wrong numbers and empty names get a clear text", () => {
    for (const has of ["", "0", "1", "2.5", "ten", "-3"])
      expect(fromUnitBoxes([box("box", has), box("pill", "")], 2)).toHaveProperty("wrong");
    expect(fromUnitBoxes([box("", "")], 2)).toHaveProperty("wrong");
    expect(fromUnitBoxes([box("pill", "", "abc")], 2)).toHaveProperty("wrong");
  });
});

describe("product rules", () => {
  const good = { name: "Painex", units: [{ name: "pill", size: 1, price: 1 }] };
  it("a short product is enough", () => {
    expect(ProductFields.parse(good)).toMatchObject({ kind: "MEDICINE", lowStock: 0, taxPercent: null });
  });
  it("wrong products are refused with easy words", () => {
    const text = (p: object) => ProductFields.safeParse({ ...good, ...p }).error?.issues[0].message;
    expect(text({ name: " " })).toBe("Please type the name of the product.");
    expect(text({ units: [] })).toMatch(/at least one unit/);
    expect(text({ units: [{ name: "box", size: 10, price: 1 }] })).toMatch(/smallest/);
    expect(text({ units: [{ name: "pill", size: 1, price: -1 }] })).toMatch(/less than 0/);
    expect(text({ units: [{ name: "pill", size: 1, price: 1, sell: false }] })).toMatch(/at least one unit/);
    expect(text({ taxPercent: 101 })).toMatch(/100 or less/);
    expect(
      text({
        units: [
          { name: "box", size: 10, price: 1, barcode: "5" },
          { name: "pill", size: 1, price: 1, barcode: "5" },
        ],
      }),
    ).toMatch(/same barcode/);
  });
  it("prices follow the money of the pharmacy", () => {
    expect(priceProblem([{ name: "pill", price: 1.2 }], 2)).toBeNull();
    expect(priceProblem([{ name: "pill", price: 1.234 }], 2)).toMatch(/2 numbers/);
    expect(priceProblem([{ name: "pill", price: 1.5 }], 0)).toMatch(/whole number/);
    expect(priceProblem([{ name: "pill", price: 1.234 }], 3)).toBeNull();
  });
  it("names", () => {
    expect(fullName({ name: "Painex", strength: "500 mg" })).toBe("Painex 500 mg");
    expect(fullName({ name: "Painex 500mg", strength: "500 mg" })).toBe("Painex 500mg");
    const p = { name: "Crème  Été", generic: "", brand: "", strength: "500 mg", form: "", maker: "X" };
    expect(searchTextOf(p)).toBe("creme ete 500 mg 500mg");
    expect(sameKey(p)).toBe(sameKey({ ...p, name: "creme ete", strength: "500MG", maker: "x" }));
  });
});

const product = (p: Partial<ExportProduct>): ExportProduct => ({
  kind: "MEDICINE",
  name: "Painex",
  generic: "",
  brand: "",
  strength: "",
  form: "",
  groupName: "",
  maker: "",
  shelf: "",
  needsPaper: false,
  taxPercent: null,
  lowStock: 0,
  units: [{ name: "pill", size: 1, price: 1, sell: true, barcode: null }],
  ...p,
});

/** An Excel file with these lines (column name -> value), like a person makes it. */
async function sheet(lines: Record<string, ExcelJS.CellValue>[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  const names = [...new Set(["Name", "Unit 1", ...lines.flatMap((l) => Object.keys(l))])];
  ws.addRow(names);
  for (const l of lines) ws.addRow(names.map((n) => l[n] ?? null));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("Excel", () => {
  it("what goes out comes back the same", async () => {
    const all = [
      product({
        name: "Painex",
        generic: "Paracetamol",
        strength: "500 mg",
        needsPaper: true,
        taxPercent: 0,
        lowStock: 200,
        units: [
          { name: "box", size: 100, price: 100, sell: true, barcode: "0012345678905" },
          { name: "strip", size: 10, price: 11, sell: true, barcode: null },
          { name: "pill", size: 1, price: 1.2, sell: false, barcode: null },
        ],
      }),
      product({ name: "Baby Cream", kind: "BABY" }),
    ];
    const r = await readProducts(await productsXlsx(all), 2);
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => x.product)).toMatchObject(all);
  });
  it("every mistake is in the list, with the line and the column", async () => {
    const file = await sheet([
      { Name: "Good", "Unit 1": "bottle", "Price of unit 1": 85.5 },
      { Name: "", "Unit 1": "box" },
      { Name: "No unit" },
      { Name: "Bad price", "Unit 1": "box", "Price of unit 1": "12 dollars" },
      { Name: "Bad inside", "Unit 1": "box", "Unit 2": "pill", "How many of unit 2 in unit 1": 2.5 },
      { Name: "Bad words", Type: "Food", "Needs a doctor's paper": "maybe", "Unit 1": "box" },
      { Name: "good", "Unit 1": "bottle" },
      { Name: "Gap", "Unit 1": "box", "Unit 3": "pill", "How many of unit 3 in unit 2": 5 },
      { Name: "Long price", "Unit 1": "box", "Price of unit 1": 1.234 },
    ]);
    const r = await readProducts(file, 2);
    expect(r.total).toBe(9);
    expect(r.rows.map((x) => x.product.name)).toEqual(["Good"]);
    const at = (row: number) => r.problems.filter((p) => p.row === row);
    expect(at(3)[0]).toMatchObject({ column: "Name" });
    expect(at(4)[0]).toMatchObject({ column: "Unit 1" });
    expect(at(5)[0]).toMatchObject({ column: "Price of unit 1", text: "The price must be a number." });
    expect(at(6)[0].text).toMatch(/whole number/);
    expect(at(7).map((p) => p.column)).toEqual(["Type", "Needs a doctor's paper"]);
    expect(at(8)[0].text).toMatch(/also on line 2/);
    expect(at(9)[0].text).toMatch(/Unit 2 is empty/);
    expect(at(10)[0].text).toMatch(/2 numbers after the dot/);
  });
  it("numbers as barcodes, formulas, empty lines and other column orders are fine", async () => {
    const file = await sheet([
      {
        "Unit 1": "box",
        "Barcode of unit 1": 6001234567890,
        Name: "One",
        "Price of unit 1": { formula: "2*50", result: 100 },
      },
      {},
      { "Unit 1": "piece", Name: { richText: [{ text: "Tw" }, { text: "o" }] } },
    ]);
    const r = await readProducts(file, 2);
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => [x.product.name, x.product.units[0].price, x.product.units[0].barcode])).toEqual([
      ["One", 100, "6001234567890"],
      ["Two", 0, null],
    ]);
  });
  it("a price that Excel counted has no small errors: 10 * 1.15 is 11.5", async () => {
    const r = await readProducts(
      await sheet([
        { Name: "One", "Unit 1": "box", "Price of unit 1": 11.499999999999998 },
        { Name: "Two", "Unit 1": "box", "Price of unit 1": { formula: "0.1+0.2", result: 0.1 + 0.2 } },
      ]),
      2,
    );
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => x.product.units[0].price)).toEqual([11.5, 0.3]);
  });
  it("a column with a wrong name is told, not only left out", async () => {
    const r = await readProducts(await sheet([{ Name: "One", "Unit 1": "box", Price: 20, Empty: "" }]), 2);
    expect(r.unknown).toEqual(["Price"]);
    expect((await readProducts(await productsXlsx([product({ name: "Fine" })]), 2)).unknown).toEqual([]);
  });
  it("two lines with the same barcode", async () => {
    const line = { "Unit 1": "box", "Barcode of unit 1": "77" };
    const r = await readProducts(
      await sheet([
        { ...line, Name: "One" },
        { ...line, Name: "Two" },
      ]),
      2,
    );
    expect(r.problems).toEqual([{ row: 3, column: "Barcode of unit 1", text: "This barcode is also on line 2." }]);
  });
  it("files that are not right get a clear answer", async () => {
    await expect(readProducts(Buffer.from("Name;Unit\nA;b"), 2)).rejects.toThrow(/not an Excel file/);
    await expect(readProducts(Buffer.from("PK\x03\x04 broken"), 2)).rejects.toThrow(/cannot be opened|empty/);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("A").addRow(["Product", "Price"]);
    wb.worksheets[0].addRow(["x", 1]);
    await expect(readProducts(Buffer.from(await wb.xlsx.writeBuffer()), 2)).rejects.toThrow(/column "Name"/);
  });
  it("the empty form has all columns and no products", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await productsXlsx([], { examples: true })) as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Products", "How to fill in", "Examples"]);
    expect((wb.worksheets[0].getRow(1).values as string[]).slice(1)).toEqual(COLUMNS.map((c) => c.label));
    expect(wb.worksheets[0].rowCount).toBe(1);
  });
  it("knows the real size of a packed file", async () => {
    const file = await productsXlsx(Array.from({ length: 500 }, (_, i) => product({ name: `Product ${i}` })));
    expect(unpackedSize(file)).toBeGreaterThan(file.length * 2);
  });
  it("20,000 products: other people do not have to wait while the file is made", async () => {
    const all = Array.from({ length: 20_000 }, (_, i) => product({ name: `Product ${i}` }));
    let longest = 0;
    let last = performance.now();
    const clock = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 5);
    const file = await productsXlsx(all);
    clearInterval(clock);
    // Before, all others waited 2 to 7 seconds.
    expect(longest).toBeLessThan(700);
    expect((await readProducts(file, 2)).rows).toHaveLength(20_000);
  }, 60_000);
});
