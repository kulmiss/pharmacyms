import ExcelJS from "exceljs";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterAll, expect, it } from "vitest";
import { writeList } from "@/modules/system/excel";

const dir = mkdtempSync(join(tmpdir(), "pms-excel-"));
afterAll(() => rmSync(dir, { recursive: true }));

it("the Excel lists of the full backup: more lines than one page can hold go on the next page, very long text is cut", async () => {
  const all = Array.from({ length: 1205 }, (_, i) => ({ id: String(i), text: i === 7 ? "x".repeat(40_000) : `t${i}` }));
  const file = join(dir, "list.xlsx");
  await writeList(
    file,
    "Sales",
    [
      { label: "Id", width: 10 },
      { label: "Text", width: 10 },
    ],
    async (last) => {
      const start = last ? Number(last.id) + 1 : 0;
      return all.slice(start, start + 500);
    },
    (r) => [Number(r.id), r.text],
    600, // in real life a million
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  expect(wb.worksheets.map((w) => [w.name, w.rowCount, w.getCell("A1").value, w.getCell("A2").value])).toEqual([
    ["Sales", 601, "Id", 0],
    ["Sales 2", 601, "Id", 600],
    ["Sales 3", 6, "Id", 1200],
  ]);
  // Excel takes 32,767 letters at most.
  expect(String(wb.worksheets[0].getCell("B9").value)).toHaveLength(32_003);
});
