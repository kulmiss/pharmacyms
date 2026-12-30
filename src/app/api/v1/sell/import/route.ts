import { query, readLimited, route } from "@/lib/api";
import { MAX_SALES_FILE } from "@/lib/file-limits";
import { addFile } from "@/modules/sales/stick";

/** A file from a computer without internet. ?from = where the last part stopped. */
export const POST = route({ perm: "approvals.give", feature: "sales" }, async ({ req, user }) => {
  const from = Number(query(req).get("from"));
  const text = (await readLimited(req, MAX_SALES_FILE, "This file is too big.")).toString("utf8");
  return addFile(user, text, Number.isInteger(from) && from > 0 ? from : 0);
});
