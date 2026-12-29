import { Prisma } from "@prisma/client";
import { route, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { searchProducts } from "@/modules/products/service";
import { readCount } from "@/modules/stock/counts";
import { toBatch } from "@/modules/stock/move";

/** One count with its lines. show = "" all, "todo" not counted yet, "diff" another number than in the system. */
export const GET = route({ perm: "stock.count" }, async ({ req, user, params }) => {
  const c = await readCount(user, params.id);
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const search = q.get("q")?.trim();
  const show = q.get("show");
  const found = search ? await searchProducts(search) : null;
  const which = Prisma.sql`l."countId" = ${c.id}
    ${found ? Prisma.sql`AND l."productId" = ANY(${found})` : Prisma.empty}
    ${show === "todo" ? Prisma.sql`AND l.counted IS NULL` : Prisma.empty}
    ${show === "diff" ? Prisma.sql`AND l.counted <> l.expected` : Prisma.empty}`;
  const [all, counted, diff, ids] = await Promise.all([
    db.stockCountLine.count({ where: { countId: c.id } }),
    db.stockCountLine.count({ where: { countId: c.id, counted: { not: null } } }),
    db.$queryRaw<{ lines: number; value: unknown }[]>`
      SELECT count(*)::int AS lines, coalesce(sum((l.counted - l.expected) * b.cost), 0) AS value
      FROM "StockCountLine" l JOIN "Batch" b ON b.id = l."batchId"
      WHERE l."countId" = ${c.id} AND l.counted <> l.expected`,
    // By shelf, then by name: like a walk through the shop.
    db.$queryRaw<{ id: string; total: number }[]>`
      SELECT l.id, (count(*) OVER ())::int AS total FROM "StockCountLine" l
      JOIN "Batch" b ON b.id = l."batchId" JOIN "Product" p ON p.id = l."productId"
      LEFT JOIN "ProductPlace" pl ON pl."productId" = p.id AND pl."branchId" = ${c.branchId}
      WHERE ${which}
      ORDER BY nullif(coalesce(pl.shelf, p.shelf), '') NULLS LAST, p.name, p.strength, p.id, b.expiry, l.id
      LIMIT ${take} OFFSET ${skip}`,
  ]);
  const pageIds = ids.map((l) => l.id);
  const total = ids[0]?.total ?? 0;
  const lines = await db.stockCountLine.findMany({ where: { id: { in: pageIds } } });
  lines.sort((x, y) => pageIds.indexOf(x.id) - pageIds.indexOf(y.id));
  const [products, batches] = await Promise.all([
    db.product.findMany({
      where: { id: { in: lines.map((l) => l.productId) } },
      include: { units: { orderBy: { size: "desc" } }, places: { where: { branchId: c.branchId } } },
    }),
    db.batch.findMany({ where: { id: { in: lines.map((l) => l.batchId) } } }),
  ]);
  const p = new Map(products.map((x) => [x.id, { ...x, shelf: x.places[0]?.shelf ?? x.shelf }]));
  const b = new Map(batches.map((x) => [x.id, x]));
  return {
    count: c,
    all,
    counted,
    different: diff[0].lines,
    differenceValue: can(user, "costs.view") ? Number(diff[0].value) : null,
    total,
    lines: lines.map((l) => {
      const x = p.get(l.productId)!;
      return {
        ...l,
        batch: toBatch(b.get(l.batchId)!, false),
        product: {
          id: x.id,
          name: x.name,
          strength: x.strength,
          shelf: x.shelf,
          units: x.units.map((u) => ({ name: u.name, size: u.size })),
        },
      };
    }),
  };
});
