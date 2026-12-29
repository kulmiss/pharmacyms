// Makes an Excel file row by row. The normal way of the library makes the whole file in one go: with 20,000 products
// everybody in the pharmacy waited 2 seconds, and 3 people at the same moment used 3 GB of memory.
import ExcelJS from "exceljs";
import { PassThrough } from "stream";
import { finished } from "stream/promises";

export type Book = ExcelJS.stream.xlsx.WorkbookWriter;

/** fill() adds the pages. Every row and page must be finished with commit(), and it cannot change after that. */
export async function excelFile(fill: (book: Book) => Promise<void> | void) {
  const chunks: Buffer[] = [];
  const out = new PassThrough();
  out.on("data", (c: Buffer) => chunks.push(c));
  const ended = finished(out);
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true, useSharedStrings: true });
  await fill(book);
  await book.commit();
  await ended;
  return Buffer.concat(chunks);
}
