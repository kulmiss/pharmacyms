import { route, query, fail, readLimited } from "@/lib/api";
import { alone } from "@/lib/alone";
import { MAX_UPLOAD } from "@/lib/storage";
import { checkImport, saveImport } from "@/modules/products/import";

/** Body = the Excel file. Without ?save=1 it only checks: what is new, what changes, and all mistakes. */
export const POST = route({ perm: "products.manage" }, async ({ req, user }) => {
  const q = query(req);
  const file = await readLimited(req, MAX_UPLOAD, "The file is too big (6 MB max). Please make smaller files.");
  if (!file.length) fail(400, "Please pick an Excel file.");
  return alone(`import|${user.id}`, async () =>
    q.get("save") === "1"
      ? { saved: await saveImport(user, file, { change: q.get("change") === "1", skipBad: q.get("skipBad") === "1" }) }
      : { check: await checkImport(user, file) },
  );
});
