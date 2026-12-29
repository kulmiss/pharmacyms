// Bug: about 1 of 40 good Excel files was refused ("cannot be opened"). The parts in the zip came in another order.
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { readdirSync } from "fs";
import { tmpdir } from "os";
import { beforeAll, expect, it } from "vitest";
import { readSheet } from "@/modules/products/excel";

const PARTS = ["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml"];
const PAGE = "xl/worksheets/sheet1.xml";
let zip: JSZip;
beforeAll(async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(["Name", "Expiry"]);
  ws.addRow(["Paramol", new Date("2099-03-31T00:00:00Z")]).getCell(2).numFmt = "yyyy-mm-dd";
  wb.addWorksheet("Help").addRow(["Do not read me"]);
  zip = await JSZip.loadAsync((await wb.xlsx.writeBuffer()) as unknown as Uint8Array);
});
const file = async (first: string[]) => {
  const out = new JSZip();
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  for (const n of [...first, ...names.filter((x) => !first.includes(x))])
    out.file(n, await zip.file(n)!.async("uint8array"));
  return out.generateAsync({ type: "nodebuffer" });
};
const orders = (rest: string[]): string[][] =>
  rest.length ? rest.flatMap((x) => orders(rest.filter((y) => y !== x)).map((o) => [x, ...o])) : [[]];

it("a file without styles and without a list of texts, and a first page with another number", async () => {
  const out = new JSZip();
  const text = (n: string) => zip.file(n)!.async("string");
  out.file("xl/workbook.xml", await text(PARTS[0]));
  out.file(PARTS[1], (await text(PARTS[1])).replace("worksheets/sheet1.xml", "/xl/worksheets/sheet7.xml"));
  out.file("xl/worksheets/sheet2.xml", await text("xl/worksheets/sheet2.xml"));
  out.file(
    "xl/worksheets/sheet7.xml",
    '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="str"><v>Paramol</v></c></row></sheetData></worksheet>',
  );
  const rows = await readSheet(await out.generateAsync({ type: "nodebuffer" }));
  expect(rows.map((r) => r.cells.get("name"))).toEqual(["Paramol"]);
});

it("a long file with letters of many languages: every letter stays right", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Long");
  const names = Array.from({ length: 9000 }, (_, i) => `ፓራሞል دواء ${"é".repeat(i % 7)}💊 ${i}`);
  ws.addRow(["Name"]);
  for (const n of names) ws.addRow([n]);
  const rows = await readSheet(Buffer.from(await wb.xlsx.writeBuffer()));
  expect(rows.map((r) => r.cells.get("name"))).toEqual(names);
});

it("a small zip that becomes very big and lies about it: it stops", async () => {
  const out = new JSZip();
  out.file("xl/workbook.xml", Buffer.alloc(160 * 1024 * 1024), { createFolders: false });
  const file: Buffer = await out.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  file.writeUInt32LE(1000, file.lastIndexOf("PK\x01\x02", undefined, "latin1") + 24);
  expect(file.length).toBeLessThan(1024 * 1024);
  await expect(readSheet(file)).rejects.toThrow(/too big/);
}, 30_000); // making this file takes some seconds

it("a zip that is not an Excel file: a clear message", async () => {
  const out = new JSZip();
  out.file("hello.txt", "hello");
  await expect(readSheet(await out.generateAsync({ type: "nodebuffer" }))).rejects.toThrow(/cannot be opened/);
});

it("reads the file and its dates in every order of the parts, and leaves no helper files", async () => {
  const left = () => readdirSync(tmpdir()).filter((n) => /^tmp-/.test(n)).length;
  const before = left();
  const all = orders([...PARTS, PAGE]);
  expect(all).toHaveLength(120);
  for (const order of all) {
    const rows = await readSheet(await file(order));
    expect(
      rows.map((r) => [...r.cells.values()].slice(1)),
      order.join(" "),
    ).toEqual([["Paramol", "2099-03-31"]]);
  }
  expect(left()).toBe(before);
});
