import { query, route } from "@/lib/api";
import { openBoxes } from "@/modules/sales/cash";

/** The cash boxes that are open now, for money that goes out. */
export const GET = route({ perm: ["returns.do", "moneyout.add", "buying.pay"] }, async ({ req, user }) => ({
  boxes: await openBoxes(user, query(req).get("branchId")),
}));
