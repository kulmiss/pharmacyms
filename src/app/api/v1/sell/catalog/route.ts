import { query, route } from "@/lib/api";
import { catalog } from "@/modules/sales/catalog";
import { needRegister } from "@/modules/sales/registers";

/** ?since=... only what changed after that moment. */
export const GET = route({ perm: ["sales.sell", "shifts.do"], feature: "sales" }, async ({ req }) => {
  const reg = await needRegister(req);
  const at = new Date(query(req).get("since") ?? "");
  return catalog(reg.branchId, Number.isNaN(at.getTime()) ? null : at);
});
