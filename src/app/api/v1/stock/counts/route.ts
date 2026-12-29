import { route, body, query } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { listBranch } from "@/modules/stock/branch";
import { NewCount, openCount } from "@/modules/stock/counts";

export const GET = route({ perm: "stock.count" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const status = q.get("status");
  const where = { ...(branchId ? { branchId } : {}), ...(status ? { status } : {}) };
  const [counts, total] = await Promise.all([
    db.stockCount.findMany({
      where,
      orderBy: { number: "desc" },
      skip,
      take,
      include: { _count: { select: { lines: true } } },
    }),
    db.stockCount.count({ where }),
  ]);
  const done = await db.stockCountLine.groupBy({
    by: ["countId"],
    where: { countId: { in: counts.map((c) => c.id) }, counted: { not: null } },
    _count: true,
  });
  const counted = new Map(done.map((d) => [d.countId, d._count]));
  return { total, counts: counts.map((c) => ({ ...c, lines: c._count.lines, counted: counted.get(c.id) ?? 0 })) };
});

export const POST = route({ perm: "stock.count", once: true }, async ({ req, user }) => ({
  count: await openCount(user, await body(req, NewCount)),
}));
