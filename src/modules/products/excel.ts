// Products from and to Excel. The same columns are used for the empty form, for the export and for the import.
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { Readable } from "stream";
import { ApiError, fail } from "@/lib/api";
import { excelFile } from "@/lib/excel-file";
import { breathe } from "@/lib/lines";
import { typedNumber } from "@/lib/money";
import { KINDS, MAX_UNITS, plain, priceProblem, ProductFields, sameKey, type Kind, type ProductInput } from "./rules";

export const EXCEL_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const MAX_ROWS = 20_000;
export const UNITS = MAX_UNITS;
type Key = string;
type Col = { key: Key; label: string; width: number; help: string };

const unitCols = (n: number): Col[] => [
  {
    key: `unit${n}`,
    label: `Unit ${n}`,
    width: 12,
    help: n === 1 ? "The biggest unit, like box." : "A smaller unit, like strip or pill. You can leave it empty.",
  },
  ...(n > 1
    ? [
        {
          key: `has${n}`,
          label: `How many of unit ${n} in unit ${n - 1}`,
          width: 18,
          help: `Like 10: one unit ${n - 1} has 10 of unit ${n}.`,
        },
      ]
    : []),
  {
    key: `price${n}`,
    label: `Price of unit ${n}`,
    width: 14,
    help: "Only the number, like 120.50. You can leave it empty and set the price later.",
  },
  {
    key: `sell${n}`,
    label: `Sell unit ${n}`,
    width: 12,
    help: "No = customers cannot buy this unit. Empty means Yes.",
  },
  { key: `barcode${n}`, label: `Barcode of unit ${n}`, width: 18, help: "You can leave it empty." },
];

export const COLUMNS: Col[] = [
  { key: "name", label: "Name", width: 32, help: "You must fill in this one." },
  { key: "kind", label: "Type", width: 20, help: Object.values(KINDS).join(", ") + ". Empty means Medicine." },
  {
    key: "generic",
    label: "General medicine name",
    width: 26,
    help: "Like Paracetamol. The counter uses it to find other products with the same medicine.",
  },
  { key: "brand", label: "Brand", width: 18, help: "" },
  { key: "strength", label: "Strength", width: 12, help: "Like 500 mg." },
  { key: "form", label: "Form", width: 14, help: "Like Tablet, Syrup or Cream." },
  { key: "groupName", label: "Group", width: 20, help: "Like Pain and fever." },
  { key: "maker", label: "Maker", width: 20, help: "" },
  { key: "shelf", label: "Shelf place", width: 12, help: "Like A3." },
  { key: "needsPaper", label: "Needs a doctor's paper", width: 16, help: "Yes or No. Empty means No." },
  {
    key: "taxPercent",
    label: "Own tax percent",
    width: 14,
    help: "Empty means the normal tax from Settings. 0 means no tax.",
  },
  {
    key: "lowStock",
    label: "Lowest stock",
    width: 14,
    help: "Warn when there is this much or less. Count in the smallest unit.",
  },
  ...Array.from({ length: UNITS }, (_, i) => unitCols(i + 1)).flat(),
];

/** The columns with words or codes. A day is never right here. */
const TEXT_KEYS: Key[] = [
  ...["name", "generic", "brand", "strength", "form", "groupName", "maker", "shelf"],
  ...Array.from({ length: UNITS }, (_, i) => [`unit${i + 1}`, `barcode${i + 1}`]).flat(),
];

export type ExportProduct = Omit<ProductInput, "units" | "photoUrl" | "kind"> & {
  kind: string;
  units: { name: string; size: number; price: number; sell: boolean; barcode: string | null }[]; // big first
};

/** The empty form (no products), or the list of products to change and put back. */
export async function productsXlsx(products: ExportProduct[], opts: { examples?: boolean } = {}) {
  return excelFile(async (wb) => {
    const ws = wb.addWorksheet("Products", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
    ws.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }));
    // Text stays text: Excel would change a long barcode to 5.9E+12, and the shelf "1-2" to the 2nd of January.
    for (const key of TEXT_KEYS) ws.getColumn(key).numFmt = "@";
    const head = ws.addRow(COLUMNS.map((c) => c.label));
    head.height = 32;
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
      c.alignment = { wrapText: true, vertical: "middle" };
    });
    head.commit();
    let n = 0;
    for (const p of products) {
      ws.addRow(toRow(p)).commit();
      if (++n % 100 === 0) await breathe();
    }
    ws.commit();
    const help = wb.addWorksheet("How to fill in");
    help.columns = [{ width: 34 }, { width: 90 }];
    const say = (a: string, b = "", bold = false) => {
      const row = help.addRow([a, b]);
      row.font = { bold };
      row.commit();
    };
    say('How to fill in the page "Products"', "", true);
    say("One line is one product.");
    say("Do not change the names of the columns.");
    say("Save the file as Excel (.xlsx). Then open Products, press Excel import and pick the file.");
    say("The system first shows all mistakes. Nothing is saved before you press Save.");
    say("");
    say("Column", "What to type", true);
    for (const c of COLUMNS) say(c.label, c.help);
    help.commit();
    if (opts.examples) {
      const ex = wb.addWorksheet("Examples");
      ex.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }));
      const top = ex.addRow(COLUMNS.map((c) => c.label));
      top.font = { bold: true };
      top.commit();
      for (const p of EXAMPLES) ex.addRow(toRow(p)).commit();
      ex.commit();
    }
  });
}

function toRow(p: ExportProduct) {
  const row: Record<Key, string | number> = {
    name: p.name,
    kind: KINDS[p.kind as Kind] ?? p.kind,
    generic: p.generic,
    brand: p.brand,
    strength: p.strength,
    form: p.form,
    groupName: p.groupName,
    maker: p.maker,
    shelf: p.shelf,
    needsPaper: p.needsPaper ? "Yes" : "No",
    taxPercent: p.taxPercent ?? "",
    lowStock: p.lowStock || "",
  };
  p.units.slice(0, UNITS).forEach((u, i) => {
    const n = i + 1;
    row[`unit${n}`] = u.name;
    if (i) row[`has${n}`] = p.units[i - 1].size / u.size;
    row[`price${n}`] = u.price || "";
    row[`sell${n}`] = u.sell ? "Yes" : "No";
    row[`barcode${n}`] = u.barcode ?? "";
  });
  return COLUMNS.map((c) => row[c.key] ?? "");
}

const example = (name: string, more: Partial<ExportProduct>): ExportProduct => ({
  name,
  kind: "MEDICINE",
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
  units: [],
  ...more,
});
const EXAMPLES = [
  example("Example Pain Tablet", {
    generic: "Paracetamol",
    strength: "500 mg",
    form: "Tablet",
    groupName: "Pain and fever",
    shelf: "A3",
    lowStock: 200,
    units: [
      { name: "box", size: 100, price: 100, sell: true, barcode: "0001112223334" },
      { name: "strip", size: 10, price: 11, sell: true, barcode: null },
      { name: "pill", size: 1, price: 1.2, sell: true, barcode: null },
    ],
  }),
  example("Example Cough Syrup", {
    strength: "100 ml",
    form: "Syrup",
    units: [{ name: "bottle", size: 1, price: 85, sell: true, barcode: null }],
  }),
  example("Example Baby Cream", {
    kind: "BABY",
    units: [
      { name: "pack", size: 6, price: 500, sell: true, barcode: null },
      { name: "tube", size: 1, price: 90, sell: true, barcode: null },
    ],
  }),
];

// ---------- Reading ----------

export type RowProblem = { row: number; column: string; text: string };
export type ReadRow = { row: number; product: ProductInput; given: Set<Key> };

/** An Excel file is a zip. A bad one can be small and become many GB. The sizes stand at the end of the file. */
export function unpackedSize(data: Buffer) {
  let size = 0;
  for (let at = data.indexOf("PK\x01\x02", 0, "latin1"); at >= 0 && at + 46 <= data.length;) {
    size += data.readUInt32LE(at + 24);
    at = data.indexOf("PK\x01\x02", at + 46, "latin1");
  }
  return size;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  // 12 good numbers are enough. A price that Excel counted (like 10 * 1.15) can be 11.499999999999998, and shows 11.50.
  if (typeof v === "number") return Number.isInteger(v) ? v.toFixed(0) : String(Number(v.toPrecision(12)));
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return cellText(v.text as ExcelJS.CellValue);
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    return ""; // an error like #REF!, or a formula without an answer
  }
  return String(v);
}

/** What a person sees in the cell, when that is not the number inside it. */
function shownText(v: ExcelJS.CellValue, format = ""): string {
  const inner = v && typeof v === "object" && "result" in v ? (v.result as ExcelJS.CellValue) : v;
  const look = format.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  // Typed "15%": Excel keeps 0.15. Before, the tax was 0.15 percent, and a cream with the strength "1%" had "0.01".
  if (typeof inner === "number" && look.includes("%")) return `${cellText(inner * 100)}%`;
  // Typed "03/2027": Excel shows "Mar-27" and keeps the 1st of March. But it means the whole month.
  if (inner instanceof Date && look && !/d/i.test(look) && /y/i.test(look)) return cellText(inner).slice(0, 7);
  return cellText(v);
}
const isDay = (v: ExcelJS.CellValue) =>
  v instanceof Date || (!!v && typeof v === "object" && "result" in v && (v.result as unknown) instanceof Date);

/** For a column with words or codes, like the batch number: "2-24" can be a day now, and nobody knows what it was. */
export const DAY_NOT_TEXT = "Excel changed this to a date. Make the cell a text, and type it again.";

const MAX_UNPACKED = 150 * 1024 * 1024;
const TOO_BIG = "This Excel file is too big. Please make smaller files.";

/** Text in pieces of one size, so a long file does not fill the memory. */
function* pieces(text: string) {
  for (let i = 0; i < text.length; i += 65_536) yield text.slice(i, i + 65_536);
}

/** The steps inside the library's reader. It has them, but not in its types (exceljs 4.4). */
type Steps = {
  parse: () => AsyncGenerator;
  _parseWorkbook: (part: Readable) => Promise<void>;
  _parseStyles: (part: Readable) => Promise<void>;
  _parseSharedStrings: (part: Readable) => AsyncGenerator;
  _parseWorksheet: (part: Iterable<string>, no: string) => Generator;
};

/**
 * Opens the first page of an Excel file.
 * The file is a zip, and its parts can come in any order. The library reads them in the order of the file: in some
 * orders it crashes, or loses the texts and the dates. So we open the zip, and give it the parts in the right order.
 */
async function openFile(data: Buffer) {
  const zip = await JSZip.loadAsync(data as unknown as Uint8Array);
  let size = 0;
  const read = async (name: string) => {
    const file = zip.file(name);
    if (!file) return "";
    const chunks: Buffer[] = [];
    // The sizes that stand in the file can be a lie. So it stops when it really gets too big.
    // ("wrap": the zip library gives an old kind of stream.)
    for await (const c of new Readable().wrap(file.nodeStream())) {
      if ((size += c.length) > MAX_UNPACKED) fail(400, TOO_BIG);
      chunks.push(c as Buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  };
  const book = await read("xl/workbook.xml");
  const links = await read("xl/_rels/workbook.xml.rels");
  // The first page is the first one in the list of the book. Its file can have any number.
  const id = /<(?:\w+:)?sheet\s[^>]*?\w+:id="([^"]+)"/.exec(book)?.[1];
  const link = links.match(/<(?:\w+:)?Relationship\s[^>]*>/g)?.find((x) => x.includes(` Id="${id}"`));
  const target = / Target="\/?(?:xl\/)?([^"]+)"/.exec(link ?? "")?.[1];
  const page =
    target && zip.file(`xl/${target}`)
      ? `xl/${target}`
      : Object.keys(zip.files).find((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  if (!page || !book) throw new Error("no page in the file");
  const [styles, texts, lines] = [await read("xl/styles.xml"), await read("xl/sharedStrings.xml"), await read(page)];

  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([]), {
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "cache",
    worksheets: "emit",
    entries: "emit",
  });
  const steps = reader as unknown as Steps;
  steps.parse = async function* () {
    await steps._parseWorkbook(Readable.from(pieces(book)));
    if (styles) await steps._parseStyles(Readable.from(pieces(styles)));
    if (texts) yield* steps._parseSharedStrings(Readable.from(pieces(texts)));
    yield* steps._parseWorksheet(pieces(lines), "1");
  };
  return reader;
}

/** days = the columns where Excel has a day in this line, not a text. */
export type SheetRow = { row: number; cells: Map<string, string>; days: Set<string> };

/** All lines of the first page of the file: { "column name": text }, with the number of the line in Excel. */
export async function readSheet(
  data: Buffer,
  heads: string[] = [], // the names of the columns are put in here, as they stand in the file
): Promise<SheetRow[]> {
  if (data.subarray(0, 2).toString("latin1") !== "PK")
    fail(400, "This is not an Excel file. Please save it as Excel (.xlsx) and try again.");
  if (unpackedSize(data) > MAX_UNPACKED) fail(400, TOO_BIG);
  const out: SheetRow[] = [];
  let names: string[] = [];
  try {
    for await (const sheet of await openFile(data)) {
      let n = 0;
      for await (const row of sheet) {
        const values = (row.values ?? []) as ExcelJS.CellValue[];
        const texts = values.map((v, i) => (v == null ? "" : shownText(v, row.getCell(i).numFmt).trim()));
        if (++n % 500 === 0) await breathe();
        if (!texts.some(Boolean)) continue;
        if (!names.length) {
          heads.push(...Array.from(texts, (t) => t ?? ""));
          names = heads.map(plain);
          continue;
        }
        if (out.length >= MAX_ROWS) fail(400, `This file has more than ${MAX_ROWS} lines. Please make smaller files.`);
        out.push({
          row: row.number,
          cells: new Map(names.map((name, i) => [name, (texts[i] ?? "").slice(0, 1000).toWellFormed()])),
          days: new Set(names.filter((_, i) => isDay(values[i]))),
        });
      }
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    console.error("Excel file not read", e);
    fail(400, "This Excel file cannot be opened. Please open it in Excel, save it again as .xlsx and try again.");
  }
  if (!names.length) fail(400, "This file is empty.");
  return out;
}

const YES = ["yes", "y", "true", "1", "x"];
const NO = ["no", "n", "false", "0"];

/** Makes products from the lines of the file. Every mistake is in the list, not only the first one. */
export async function readProducts(data: Buffer, decimals: number) {
  const heads: string[] = [];
  const lines = await readSheet(data, heads);
  const problems: RowProblem[] = [];
  const rows: ReadRow[] = [];
  const names = new Set(lines[0]?.cells.keys());
  if (lines.length)
    for (const must of ["Name", "Unit 1"])
      if (!names.has(plain(must)))
        fail(400, `The column "${must}" is not in the file. Please use the empty form from this page.`);
  const seen = new Map<string, number>();
  const codes = new Map<string, number>();
  for (const [i, line] of lines.entries()) {
    if (i % 500 === 0) await breathe();
    const bad = (key: Key, text: string) =>
      problems.push({ row: line.row, column: COLUMNS.find((c) => c.key === key)?.label ?? "", text });
    const before = problems.length;
    const given = new Set<Key>();
    const get = (key: Key) => {
      const v = line.cells.get(plain(COLUMNS.find((c) => c.key === key)!.label)) ?? "";
      if (v) given.add(key);
      return v;
    };
    for (const key of TEXT_KEYS)
      if (line.days.has(plain(COLUMNS.find((c) => c.key === key)!.label))) bad(key, DAY_NOT_TEXT);
    const number = (key: Key, what: string) => {
      const text = get(key);
      const n = typedNumber(key === "taxPercent" ? text.replace(/\s*%$/, "") : text, decimals);
      if (n !== null && Number.isNaN(n)) bad(key, `${what} must be a number.`);
      return n !== null && Number.isNaN(n) ? null : n;
    };
    const yesNo = (key: Key, empty: boolean) => {
      const v = plain(get(key));
      if (!v) return empty;
      if (!YES.includes(v) && !NO.includes(v)) bad(key, "Please type Yes or No.");
      return YES.includes(v);
    };
    const kindText = plain(get("kind"));
    const kind = kindText
      ? (Object.keys(KINDS) as Kind[]).find((k) => plain(KINDS[k]) === kindText || plain(k) === kindText)
      : "MEDICINE";
    if (!kind) bad("kind", `Please type one of these: ${Object.values(KINDS).join(", ")}.`);

    // Units: big first in the file. The size of each one in the smallest unit is counted from the end.
    const units: { name: string; has: number; price: number; sell: boolean; barcode: string | null }[] = [];
    for (let n = 1; n <= UNITS; n++) {
      const name = get(`unit${n}`);
      const has = n > 1 ? number(`has${n}`, "This") : 1;
      const price = number(`price${n}`, "The price");
      const sell = yesNo(`sell${n}`, true);
      const barcode = get(`barcode${n}`) || null;
      if (!name) {
        if (price || barcode || (n > 1 && has)) bad(`unit${n}`, `Please type the name of unit ${n}.`);
        else if (n === 1 && get("name")) bad("unit1", "Please type the name of the unit, like box or piece.");
        continue;
      }
      if (n > 1 && units.length < n - 1) bad(`unit${n}`, `Unit ${n - 1} is empty. Please fill in unit ${n - 1} first.`);
      if (n > 1 && has === null) bad(`has${n}`, `Please type how many "${name}" are in the bigger unit.`);
      else if (n > 1 && (!Number.isInteger(has) || has! < 2)) bad(`has${n}`, "This must be a whole number, 2 or more.");
      units.push({ name, has: has ?? 1, price: price ?? 0, sell, barcode });
      if (barcode) {
        if (/^\d(\.\d+)?e\+?\d+$/i.test(barcode))
          bad(`barcode${n}`, "Excel changed this barcode. Make the cell a text, and type the barcode again.");
        const first = codes.get(barcode);
        if (first) bad(`barcode${n}`, `This barcode is also on line ${first}.`);
        else codes.set(barcode, line.row);
      }
    }
    let size = 1;
    const sized = [...units].reverse().map(({ has, ...u }) => {
      const unit = { ...u, size };
      size *= has;
      return unit;
    });
    const parsed = ProductFields.safeParse({
      kind: kind ?? "MEDICINE",
      ...Object.fromEntries(
        ["name", "generic", "brand", "strength", "form", "groupName", "maker", "shelf"].map((k) => [k, get(k)]),
      ),
      needsPaper: yesNo("needsPaper", false),
      taxPercent: number("taxPercent", "The tax percent"),
      lowStock: number("lowStock", "The lowest stock") ?? 0,
      units: sized.reverse(),
    });
    if (!parsed.success) {
      if (problems.length === before)
        for (const issue of parsed.error.issues) bad(String(issue.path[0] ?? "name"), issue.message);
      else if (parsed.error.issues.some((x) => x.path[0] === "name"))
        bad("name", "Please type the name of the product.");
      continue;
    }
    const wrongPrice = priceProblem(parsed.data.units, decimals);
    if (wrongPrice) bad("price1", wrongPrice);
    const key = sameKey(parsed.data);
    if (seen.has(key)) bad("name", `The same product is also on line ${seen.get(key)}.`);
    else seen.set(key, line.row);
    if (problems.length === before) rows.push({ row: line.row, product: parsed.data, given });
  }
  // "Price" instead of "Price of unit 1": nobody saw that all the new prices were not used.
  const known = new Set(COLUMNS.map((c) => plain(c.label)));
  const unknown = heads.filter((h) => h && !known.has(plain(h)) && lines.some((l) => l.cells.get(plain(h))));
  return { rows, problems, total: lines.length, unknown: unknown.slice(0, 20).map((h) => h.slice(0, 60)) };
}
