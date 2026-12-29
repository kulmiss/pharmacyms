import { route, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { lastCosts } from "@/modules/stock/deliveries";
import { workBranch } from "@/modules/stock/branch";
import { buyList } from "@/modules/stock/lists";

/** What to buy for one branch: low stock, and what will be gone in a week. */
export const GET = route({ perm: ["buying.view", "stock.receive"] }, async ({ req, user }) => {
  const branchId = await workBranch(user, query(req).get("branchId"));
  const list = await buyList(branchId, user.timeZone);
  const last = can(user, "costs.view")
    ? await lastCosts(
        db,
        list.map((p) => p.id),
        branchId,
      )
    : null;
  return {
    products: list.map((p) => ({
      id: p.id,
      name: p.name,
      strength: p.strength,
      generic: p.generic,
      units: p.units.map((u) => ({ name: u.name, size: u.size })),
      stock: p.need.stock,
      low: p.need.low,
      soldPerDay: p.need.soldPerDay,
      coming: p.need.coming,
      buy: p.need.buy,
      kind: p.kind,
      /** The last buying price of one smallest unit. */
      lastCost: last?.get(p.id) ?? null,
    })),
  };
});
