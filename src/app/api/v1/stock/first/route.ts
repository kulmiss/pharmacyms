import { route, query, fail, readLimited } from "@/lib/api";
import { alone } from "@/lib/alone";
import { can } from "@/lib/auth";
import { MAX_UPLOAD } from "@/lib/storage";
import { EXCEL_TYPE } from "@/modules/products/excel";
import { workBranch } from "@/modules/stock/branch";
import { checkFirstStock, firstStockForm, saveFirstStock } from "@/modules/stock/first-excel";

/** The file with all products, to fill in the first stock. */
export const GET = route({ perm: "stock.receive" }, async () => {
  const file = await firstStockForm();
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": EXCEL_TYPE, "Content-Disposition": 'attachment; filename="first-stock.xlsx"' },
  });
});

/** Body = the Excel file. Without ?save=1 it only checks. */
export const POST = route({ perm: "stock.receive" }, async ({ req, user }) => {
  if (!can(user, "costs.view")) fail(403, "The file has buying prices. You are not allowed to see them.");
  const q = query(req);
  const branchId = await workBranch(user, q.get("branchId"));
  const file = await readLimited(req, MAX_UPLOAD, "The file is too big (6 MB max).");
  if (!file.length) fail(400, "Please pick an Excel file.");
  if (q.get("save") !== "1") return { check: await checkFirstStock(file), saved: null };
  const d = await alone(`first|${branchId}`, () => saveFirstStock(user, branchId, file));
  return { check: null, saved: { id: d.id, number: d.number } };
});
