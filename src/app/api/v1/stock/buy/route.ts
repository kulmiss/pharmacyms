import { route, query } from "@/lib/api";
import { workBranch } from "@/modules/stock/branch";
import { buyList } from "@/modules/stock/lists";

/** What to buy for one branch: low stock, and what will be gone in a week. */
export const GET = route({ perm: ["buying.view", "stock.receive"] }, async ({ req, user }) => {
  const branchId = await workBranch(user, query(req).get("branchId"));
  const list = await buyList(branchId, user.timeZone);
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
    })),
  };
});
