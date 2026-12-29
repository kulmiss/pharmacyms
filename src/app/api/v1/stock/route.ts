import { route, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { pageArgs } from "@/lib/paging";
import { listBranch } from "@/modules/stock/branch";
import { STOCK_SORTS, stockList, stockValue, type StockShow } from "@/modules/stock/lists";

const SHOWS: StockShow[] = ["", "low", "out", "below", "instock"];
type Sort = keyof typeof STOCK_SORTS;

export const GET = route({ perm: "stock.view" }, async ({ req, user }) => {
  const q = query(req);
  const seeCost = can(user, "costs.view");
  const sorts = Object.fromEntries(
    Object.keys(STOCK_SORTS)
      .filter((k) => k !== "value" || seeCost)
      .map((k) => [k, () => k as Sort]),
  );
  const { take, skip, sort } = pageArgs(q, sorts);
  const branchId = listBranch(user, q.get("branchId"));
  const show = (q.get("show") ?? "") as StockShow;
  const [{ rows, total }, value] = await Promise.all([
    stockList({
      branchId,
      q: q.get("q")?.trim(),
      group: q.get("group") ?? "",
      show: SHOWS.includes(show) ? show : "",
      sort: sort ?? undefined,
      dir: q.get("order") === "desc" ? "desc" : "asc",
      skip,
      take,
    }),
    seeCost ? stockValue(branchId) : null,
  ]);
  return { total, stockValue: value, products: rows.map((r) => ({ ...r, value: seeCost ? r.value : null })) };
});
