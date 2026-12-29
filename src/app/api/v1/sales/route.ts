import { query, route } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { saleWhere } from "@/modules/sales/lists";

export const GET = route({ perm: ["sales.view", "sales.sell"], feature: "sales" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const where = saleWhere(user, q);
  const [rows, total, sum] = await Promise.all([
    db.sale.findMany({
      where,
      orderBy: [{ at: "desc" }, { id: "asc" }],
      skip,
      take,
      include: {
        lines: { orderBy: { pos: "asc" }, select: { name: true, qty: true, unitName: true } },
        payments: { select: { name: true } },
        _count: { select: { returns: true } },
      },
    }),
    db.sale.count({ where }),
    db.sale.aggregate({ where: { AND: [where, { status: "DONE" }] }, _sum: { total: true } }),
  ]);
  return {
    total,
    /** All pages together, without cancelled sales. */
    sum: Number(sum._sum.total ?? 0),
    sales: rows.map((s) => ({
      id: s.id,
      number: s.number,
      at: s.at,
      branchId: s.branchId,
      userName: s.userName,
      total: Number(s.total),
      discount: Number(s.discount),
      status: s.status,
      returned: s._count.returns > 0,
      offline: s.offline,
      problem: !!s.problem && !s.problemSeen,
      products: s.lines.map((l) => l.name),
      payments: [...new Set(s.payments.map((p) => p.name))],
    })),
  };
});
