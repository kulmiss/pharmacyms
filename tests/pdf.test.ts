// Round 19: report PDFs printed Amharic names as nonsense letters
// (for example "አዲስ አበባ" came out as "ò5 `c."). See bug-hunt/evidence/R19-1-*.
import { describe, it, expect, vi } from "vitest";
import { inflateSync } from "zlib";
import ExcelJS from "exceljs";
import { round2 } from "@/lib/money";
import { reportToPdf, reportToXlsx } from "@/modules/reports/export";
import type { ReportRow } from "@/modules/reports/types";

const report = (rows: ReportRow[], branchName = "All branches") => ({
  type: "test",
  title: "Test",
  note: "Test.",
  from: "2026-01-01",
  to: "2026-01-02",
  today: "2026-01-02",
  branchName,
  decimals: 2,
  currency: "KES",
  columns: [
    { key: "name", label: "Name" },
    { key: "total", label: "Price", type: "money" as const },
  ],
  rows,
});

async function pdfOf(r: ReturnType<typeof report>) {
  const res = await reportToPdf(r, "Care");
  return Buffer.from(await res.arrayBuffer());
}

// All the text drawing commands of the PDF, unpacked, in one string.
function streams(pdf: Buffer) {
  const out: string[] = [];
  const s = pdf.toString("latin1");
  for (const m of s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const start = m.index! + m[0].indexOf("\n") + 1;
    try {
      out.push(inflateSync(pdf.subarray(start, start + m[1].length)).toString("latin1"));
    } catch {
      /* not packed */
    }
  }
  return out.join("\n");
}

describe("R19-1 report PDF with Amharic names", () => {
  it("puts a font with Amharic letters in the PDF and uses it for the Amharic name", async () => {
    const pdf = await pdfOf(
      report(
        [
          { name: "አበበ በቀለ", total: 10 },
          { name: "Abebe Bekele", total: 5 },
        ],
        "አዲስ አበባ",
      ),
    );
    expect(/NotoSansEthiopic/.test(pdf.toString("latin1"))).toBe(true);
  });

  it("a PDF with only English letters stays small (no extra font)", async () => {
    const pdf = await pdfOf(report([{ name: "Abebe Bekele", total: 5 }]));
    expect(/NotoSansEthiopic/.test(pdf.toString("latin1"))).toBe(false);
    expect(streams(pdf)).toMatch(/Tj|TJ/);
  });

  it("a name with both Amharic and English letters works", async () => {
    const pdf = await pdfOf(report([{ name: "አበበ (Abebe) 0911", total: 1 }]));
    const s = pdf.toString("latin1");
    expect(/NotoSansEthiopic/.test(s)).toBe(true);
    expect(/Helvetica/.test(s)).toBe(true);
  });
});

describe("UI hunt 6: files look like the screen", () => {
  it("Arabic names get their own font, also next to Amharic and English", async () => {
    const pdf = await pdfOf(report([{ name: "محمد علي (Mohamed) አበበ", total: 1 }]));
    const s = pdf.toString("latin1");
    for (const font of [/NotoSansArabic/, /NotoSansEthiopic/, /Helvetica/]) expect(font.test(s)).toBe(true);
  });

  it.each([
    ["Turkish", "Işık Şükrü Ağa", /NotoSans-Regular/],
    ["the Greek μ of μg", "Folic 400 μg", /NotoSans-Regular/],
    ["Russian", "Аптека", /NotoSans-Regular/],
    ["the money sign of Nigeria", "₦500", /NotoSans-Regular/],
    ["Hindi", "अरुण क्षत्रिय", /NotoSansDevanagari/],
    ["Bengali", "মোহাম্মদ", /NotoSansBengali/],
    ["Thai", "ยาแก้ปวด", /NotoSansThai/],
    ["Hebrew", "תרופה", /NotoSansHebrew/],
  ])("%s letters are in the PDF, not question marks", async (_, name, font) => {
    const s = (await pdfOf(report([{ name, total: 1 }]))).toString("latin1");
    expect(font.test(s)).toBe(true);
    // "?" is 3f in the drawing commands of the normal font.
    expect(streams(Buffer.from(s, "latin1"))).not.toMatch(/<(3f)+>/);
  });

  it("every font file that the PDF can ask for is there", async () => {
    // One letter of each kind. A missing file would stop the whole report.
    const name = "ሀبאԱაअঅਅઅஅఅಅഅඅกກကក ş";
    const s = (await pdfOf(report([{ name, total: 1 }]))).toString("latin1");
    expect(new Set(s.match(/NotoSans[A-Za-z]*-Regular/g)).size).toBe(19);
  });

  it("nothing is never -0", () => {
    expect(Object.is(round2(-0), 0)).toBe(true);
  });

  const excel = async (calendar?: "ethiopian") => {
    const r = report([{ name: "2026-12-24", total: 5 }]);
    const res = await reportToXlsx(r, "Care", calendar);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    return wb.worksheets[0];
  };
  it("Excel has real dates that look like the screen, and fits the paper", async () => {
    const ws = await excel();
    const c = ws.getCell("A6");
    expect(c.value).toEqual(new Date("2026-12-24T00:00:00Z"));
    expect(c.numFmt).toBe("d mmm yyyy");
    expect(ws.getCell("A2").value).toBe("All branches. From 1 Jan 2026 to 2 Jan 2026.");
    expect(ws.pageSetup).toMatchObject({ fitToPage: true, fitToWidth: 1, fitToHeight: 0 });
  });
  it("Excel uses Ethiopian dates when the company does", async () => {
    expect((await excel("ethiopian")).getCell("A6").value).toBe("15 Tahsas 2019");
  });
});

it("the time under the PDF is the time of the pharmacy", async () => {
  vi.useFakeTimers({ now: new Date("2026-01-02T22:30:00Z"), toFake: ["Date"] });
  try {
    const page = streams(await pdfOf({ ...report([]), timeZone: "Africa/Nairobi" } as ReturnType<typeof report>));
    const hex = [...page.matchAll(/<([0-9a-f]+)>/g)].map((m) => Buffer.from(m[1], "hex").toString("latin1")).join("");
    expect(hex.replace(/\s/g, "")).toContain("Madeon3Jan2026,01:30");
  } finally {
    vi.useRealTimers();
  }
});
