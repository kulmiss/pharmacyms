import type ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import path from "path";
import { excelFile, type Book } from "@/lib/excel-file";
import { breathe, inTurn } from "@/lib/lines";
import { formatDate, formatDayKey, type Calendar } from "@/lib/dates";
import type { Report, ReportColumn, ReportValue } from "./types";

/** pdfkit keeps the current font size and font in fields that its types do not list. */
type PdfInside = { _fontSize: number; _font: { ascender: number } };
const inside = (d: PDFKit.PDFDocument) => d as unknown as PdfInside;

// The normal PDF font (Helvetica) knows only the letters of Western Europe. For names with other letters we add a free
// font (Noto Sans, OFL license), and only when a PDF needs it. A name can have letters of two fonts.
const NORMAL_OK = /^[\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]*$/;
/** Turkish, Polish, Vietnamese, Greek (also the "μ" of μg), Russian, and the signs of money. */
const WIDE =
  /[\u0100-\u02FF\u0300-\u0377\u0384-\u038A\u038C\u038E-\u03A1\u03A3-\u03E1\u0400-\u052F\u1E00-\u1EFF\u2010-\u2044\u2070\u2074-\u208E\u20A0-\u20BF\u2100-\u214F]/;
/** Letters that need their own font. They join, or stand on top of each other, so a word is never cut. */
const SCRIPTS: [name: string, letters: RegExp, bold?: boolean][] = [
  ["Ethiopic", /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/, true],
  ["Arabic", /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/, true],
  ["Hebrew", /[\u0591-\u05F4]/],
  ["Armenian", /[\u0531-\u058A]/],
  ["Georgian", /[\u10A0-\u10FF]/],
  ["Devanagari", /[\u0900-\u097F]/],
  ["Bengali", /[\u0980-\u09FE]/],
  ["Gurmukhi", /[\u0A01-\u0A76]/],
  ["Gujarati", /[\u0A81-\u0AFF]/],
  ["Tamil", /[\u0B82-\u0BFA]/],
  ["Telugu", /[\u0C00-\u0C7F]/],
  ["Kannada", /[\u0C80-\u0CF2]/],
  ["Malayalam", /[\u0D00-\u0D7F]/],
  ["Sinhala", /[\u0D82-\u0DF4]/],
  ["Thai", /[\u0E01-\u0E5B]/],
  ["Lao", /[\u0E81-\u0EDF]/],
  ["Myanmar", /[\u1000-\u109F]/],
  ["Khmer", /[\u1780-\u17F9]/],
  ["KR", /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/], // Korean
  ["SC", /[\u2E80-\u312F\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/], // Chinese, Japanese
];
const fontFile = (name: string, bold: boolean) =>
  path.join(process.cwd(), "assets/fonts", `NotoSans${name}-${bold ? "Bold" : "Regular"}.ttf`);
const RIGHT_TO_LEFT = ["Arabic", "Hebrew"];

/** Signs that no font here has, but that people type in the names of products. */
const SIGNS: Record<string, string> = { "\u2212": "-", "\u2264": "<=", "\u2265": ">=", "\u2192": "->" };

// Cut a text into pieces of one font. Spaces stay with the piece before. font "" = the normal letters.
// Letters of a font we do not have (like small pictures) become "?".
function pieces(typed: string) {
  // A note can have more than one line. In a table it is one line.
  const text = typed
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/[\u2212\u2264\u2265\u2192]/g, (c) => SIGNS[c]);
  const wide = WIDE.test(text.replace(/[\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, ""));
  const out: { font: string; t: string }[] = [];
  for (const ch of text) {
    const last = out[out.length - 1];
    // Small signs inside a word (like the "joiners" of Hindi and Persian) belong to it.
    const font =
      (ch === " " || /[\u200B-\u200F]/.test(ch)) && last ? last.font : (SCRIPTS.find((s) => s[1].test(ch))?.[0] ?? "");
    if (last && last.font === font) last.t += ch;
    // Arabic is drawn from right to left, so a space at its end would land in front of it.
    else if (last && RIGHT_TO_LEFT.includes(last.font) && last.t.endsWith(" ")) {
      last.t = last.t.trimEnd();
      out.push({ font, t: ` ${ch}` });
    } else out.push({ font, t: ch });
  }
  const known = (c: string) => NORMAL_OK.test(c) || (wide && WIDE.test(c));
  return {
    wide,
    parts: out.map((p) => (p.font ? p : { font: "", t: [...p.t].map((c) => (known(c) ? c : "?")).join("") })),
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** "From 24 Nov 2026 to 25 Dec 2026", in the calendar of the pharmacy, like on the screen. */
const range = (r: Report, calendar: Calendar) =>
  r.noDates
    ? `${r.branchName}. How it is on ${formatDayKey(r.today, calendar)}.`
    : `${r.branchName}. From ${formatDayKey(r.from, calendar)} to ${formatDayKey(r.to, calendar)}.`;

const fileName = (r: Report, ext: string) =>
  r.noDates ? `${r.type}-${r.today}.${ext}` : `${r.type}-${r.from}-to-${r.to}.${ext}`;

/** The Excel way to write money: 0.00 for 2 numbers after the dot. */
export const moneyFormat = (decimals: number) => (decimals ? `#,##0.${"0".repeat(decimals)}` : "#,##0");

// Speed: a file with thousands of rows takes a second to make. Every few rows we let the app answer other people.
const ROWS_AT_ONCE = 20;

/** One Excel file, with one page (tab) for each report. */
export async function reportsXlsx(reports: Report[], company: string, calendar: Calendar) {
  return excelFile(async (wb) => {
    wb.creator = company;
    for (const r of reports) await addSheet(wb, r, company, calendar);
  });
}

async function addSheet(wb: Book, r: Report, company: string, calendar: Calendar) {
  const ws = wb.addWorksheet(r.title.slice(0, 30), {
    views: [{ state: "frozen", ySplit: 5 }],
    // On paper: all columns on one page (before, the last ones, like Total, came out on another page).
    pageSetup: {
      paperSize: 9, // A4
      orientation: r.columns.length > 6 ? "landscape" : "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  // A row cannot change after it is written, so the columns come first.
  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = Math.max(
      12,
      c.label.length + 4,
      ...r.rows.slice(0, 200).map((row) => String(row[c.key] ?? "").length + 2),
    );
    if (c.type === "money") col.numFmt = moneyFormat(r.decimals);
  });
  // A real date in Excel: it looks like on the screen (24 Dec 2026) and can still be sorted.
  // Excel does not know the Ethiopian calendar, so there it is a text.
  const cell = (v: ReportValue | boolean, c: ReportColumn): ReportValue | Date => {
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (!c.day || typeof v !== "string" || !DAY.test(v)) return v ?? "";
    return calendar === "ethiopian" ? formatDayKey(v, calendar) : new Date(`${v}T00:00:00Z`);
  };
  const add = (values: (ReportValue | Date)[], font?: Partial<ExcelJS.Font>) => {
    const row = ws.addRow(values);
    if (font) row.font = font;
    return row;
  };
  add([`${company} - ${r.title}`], { bold: true, size: 14 }).commit();
  add([range(r, calendar)]).commit();
  add([r.note], { italic: true, color: { argb: "FF64748B" } }).commit();
  // The empty line above the table (the table always starts on line 5), or the warning.
  if (r.warning) add([r.warning], { bold: true, color: { argb: "FFB45309" } }).commit();
  else add([]).commit();
  const head = add(
    r.columns.map((c) => c.label),
    { bold: true, color: { argb: "FFFFFFFF" } },
  );
  head.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } }));
  head.commit();
  for (const [n, row] of r.rows.entries()) {
    const line = add(
      r.columns.map((c, i) => (row._total && i === 0 ? "Total" : cell(row[c.key], c))),
      row._total ? { bold: true } : undefined,
    );
    line.eachCell((c) => {
      if (c.value instanceof Date) c.numFmt = "d mmm yyyy";
    });
    line.commit();
    if (n % ROWS_AT_ONCE === 0) await breathe();
  }
  ws.commit();
}

export async function reportToXlsx(r: Report, company: string, calendar: Calendar = "gregorian") {
  return new Response(new Uint8Array(await inTurn(() => reportsXlsx([r], company, calendar))), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName(r, "xlsx")}"`,
    },
  });
}

/** One PDF file. Each report starts on a new page. */
export async function reportsPdf(reports: Report[], company: string, calendar: Calendar) {
  const doc = new PDFDocument({ autoFirstPage: false });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(chunks))));
  for (const r of reports) await addPages(doc, r, company, calendar);
  doc.end();
  return done;
}

async function addPages(doc: PDFKit.PDFDocument, r: Report, company: string, calendar: Calendar) {
  const page = { size: "A4", layout: r.columns.length > 6 ? "landscape" : "portrait", margin: 36 } as const;
  doc.addPage(page);
  doc.fillColor("#000000");
  // Write one text on one line. Every piece has its own font.
  // We place each piece ourselves, so the line never breaks, too long text ends with "...",
  // and Amharic and English letters sit on the same line.
  const write = (
    text: string,
    bold: boolean,
    x?: number,
    y?: number,
    opts: { width?: number; align?: string } = {},
  ) => {
    text = [...text].slice(0, 300).join(""); // a cell never shows more than this
    const cut = pieces(text);
    const base = cut.wide ? fontFile("", bold) : bold ? "Helvetica-Bold" : "Helvetica";
    const own = x === undefined;
    const X = own ? 36 : x!;
    const Y = own ? doc.y : y!;
    const width = opts.width ?? doc.page.width - 72;
    // Arabic goes from right to left, and its letters join: the whole piece must be drawn at once ("features").
    const parts = cut.parts.map((p) => ({
      ...p,
      f: p.font ? fontFile(p.font, bold && !!SCRIPTS.find((s) => s[0] === p.font)![2]) : base,
      how: RIGHT_TO_LEFT.includes(p.font) ? { features: [] as PDFKit.Mixins.OpenTypeFeatures[] } : {},
    }));
    const size = inside(doc)._fontSize;
    const w = (p: { f: string; t: string; how: object }) => doc.font(p.f).widthOfString(p.t, p.how);
    let total = parts.reduce((n, p) => n + w(p), 0);
    if (total > width) {
      const end = { font: "", t: "...", f: base, how: {} };
      const dots = w(end);
      while (parts.length && total + dots > width) {
        const last = parts[parts.length - 1];
        const chars = [...last.t];
        chars.pop();
        last.t = chars.join("");
        if (!last.t) parts.pop();
        total = parts.reduce((n, p) => n + w(p), 0);
      }
      parts.push(end);
      total += dots;
    }
    const baseAscent = inside(doc.font("Helvetica"))._font.ascender; // all lines stand on the same height
    let cx = opts.align === "right" ? X + width - total : X;
    for (const p of parts) {
      doc.font(p.f);
      const dy = ((baseAscent - inside(doc)._font.ascender) * size) / 1000;
      doc.text(p.t, cx, Y + dy, { lineBreak: false, ...p.how });
      cx += w(p);
    }
    doc.font(base);
    doc.x = 36;
    doc.y = own ? Y + doc.currentLineHeight(true) : Y;
  };
  const W = doc.page.width - 72;
  doc.fontSize(16);
  write(`${company} - ${r.title}`, true);
  doc.fontSize(10).fillColor("#475569");
  write(range(r, calendar), false);
  write(r.note, false);
  if (r.warning) {
    doc.fillColor("#b45309").font("Helvetica-Bold").text(r.warning, 36, doc.y, { width: W });
    doc.fillColor("#475569");
  }
  doc.moveDown(0.8);

  const n = r.columns.length;
  const widths = r.columns.map((c) => (c.type ? Math.max(1, c.label.length / 9) : 1.6));
  const sum = widths.reduce((a, b) => a + b, 0);
  const colW = widths.map((w) => (w / sum) * W);
  const rowH = 18;
  const fmt = (v: ReportValue | boolean, { type: t, day }: ReportColumn) =>
    v == null || v === ""
      ? ""
      : t === "money"
        ? (Number(v) || 0).toLocaleString("en-US", {
            minimumFractionDigits: r.decimals,
            maximumFractionDigits: r.decimals,
          })
        : day && DAY.test(String(v))
          ? formatDayKey(String(v), calendar)
          : String(v);

  const header = () => {
    let x = 36;
    const y = doc.y;
    doc.rect(36, y, W, rowH).fill("#0F766E");
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(8.5);
    r.columns.forEach((c, i) => {
      doc.text(c.label, x + 4, y + 5, {
        width: colW[i] - 8,
        align: c.type ? "right" : "left",
        lineBreak: false,
        ellipsis: true,
      });
      x += colW[i];
    });
    doc.y = y + rowH;
  };
  header();
  for (const [idx, row] of r.rows.entries()) {
    if (idx && idx % ROWS_AT_ONCE === 0) await breathe();
    if (doc.y + rowH > doc.page.height - 40) {
      doc.addPage(page);
      header();
    }
    const y = doc.y;
    if (row._total) doc.rect(36, y, W, rowH).fill("#E2E8F0");
    else if (idx % 2) doc.rect(36, y, W, rowH).fill("#F8FAFC");
    doc
      .fillColor("#0F172A")
      .font(row._total ? "Helvetica-Bold" : "Helvetica")
      .fontSize(8.5);
    let x = 36;
    for (let i = 0; i < n; i++) {
      const c = r.columns[i];
      const v = row._total && i === 0 ? "Total" : fmt(row[c.key], c);
      write(v, !!row._total, x + 4, y + 5, { width: colW[i] - 8, align: c.type ? "right" : "left" });
      x += colW[i];
    }
    doc.y = y + rowH;
  }
  if (!r.rows.length)
    doc
      .fillColor("#64748B")
      .fontSize(10)
      .text("No data for these dates.", 36, doc.y + 8);
  doc
    .fontSize(8)
    .fillColor("#94A3B8")
    .text(
      `Made on ${formatDate(new Date(), { timeZone: r.timeZone, calendar, time: true })}`,
      36,
      doc.page.height - 30,
      {
        lineBreak: false,
      },
    );
}

export async function reportToPdf(r: Report, company: string, calendar: Calendar = "gregorian") {
  return new Response(new Uint8Array(await inTurn(() => reportsPdf([r], company, calendar))), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName(r, "pdf")}"`,
    },
  });
}
