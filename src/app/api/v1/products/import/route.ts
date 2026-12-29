import { route, query, fail, readLimited } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { MAX_UPLOAD } from "@/lib/storage";
import { checkImport, saveImport } from "@/modules/products/import";

// One file at a time for each person: a big file takes many seconds.
const g = globalThis as unknown as { __pharmacymsImports?: Set<string> };
const busy = (g.__pharmacymsImports ??= new Set());
async function alone<T>(user: CurrentUser, run: () => Promise<T>) {
  if (busy.has(user.id)) fail(409, "Your last file is still being read. Please wait a moment.");
  busy.add(user.id);
  try {
    return await run();
  } finally {
    busy.delete(user.id);
  }
}

/** Body = the Excel file. Without ?save=1 it only checks: what is new, what changes, and all mistakes. */
export const POST = route({ perm: "products.manage" }, async ({ req, user }) => {
  const q = query(req);
  const file = await readLimited(req, MAX_UPLOAD, "The file is too big (6 MB max). Please make smaller files.");
  if (!file.length) fail(400, "Please pick an Excel file.");
  return alone(user, async () =>
    q.get("save") === "1"
      ? { saved: await saveImport(user, file, { change: q.get("change") === "1", skipBad: q.get("skipBad") === "1" }) }
      : { check: await checkImport(user, file) },
  );
});
