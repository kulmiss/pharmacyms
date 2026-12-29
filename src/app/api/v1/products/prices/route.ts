import { route, query, dayParam } from "@/lib/api";
import { db } from "@/lib/db";
import { toNum } from "@/lib/money";
import { pageArgs } from "@/lib/paging";
import { fullName } from "@/modules/products/rules";
import { searchProducts } from "@/modules/products/service";

/** Price changes: who, when, the old and the new price. For one product (productId) or for all. */
export const GET = route({ perm: "products.view" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  const search = q.get("q")?.trim();
  const productId = q.get("productId");
  const where = {
    ...(productId ? { productId } : search ? { productId: { in: await searchProducts(search) } } : {}),
    ...(from || to ? { at: { gte: from, lte: to } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.priceChange.findMany({
      where,
      include: { product: { select: { name: true, strength: true } } },
      orderBy: [{ at: "desc" }, { id: "asc" }],
      skip,
      take,
    }),
    db.priceChange.count({ where }),
  ]);
  return {
    total,
    changes: rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      product: fullName(r.product),
      unitName: r.unitName,
      oldPrice: r.oldPrice === null ? null : toNum(r.oldPrice),
      newPrice: r.newPrice === null ? null : toNum(r.newPrice),
      userName: r.userName,
      at: r.at,
    })),
  };
});
