import { query, route } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { shiftWhere, toShift } from "@/modules/sales/lists";

export const GET = route({ perm: ["shifts.view", "shifts.do"], feature: "sales" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const where = shiftWhere(user, q);
  const [rows, total] = await Promise.all([
    db.shift.findMany({ where, orderBy: [{ openedAt: "desc" }, { id: "asc" }], skip, take }),
    db.shift.count({ where }),
  ]);
  const ids = rows.map((r) => r.id);
  const [sums, registers] = await Promise.all([
    db.sale.groupBy({
      by: ["shiftId"],
      where: { shiftId: { in: ids }, status: "DONE" },
      _sum: { total: true },
      _count: true,
    }),
    db.register.findMany({ where: { id: { in: rows.map((r) => r.registerId) } }, select: { id: true, letter: true } }),
  ]);
  return {
    total,
    shifts: rows.map((r) => {
      const sum = sums.find((x) => x.shiftId === r.id);
      return {
        ...toShift(r),
        letter: registers.find((x) => x.id === r.registerId)?.letter ?? "",
        sales: sum?._count ?? 0,
        total: Number(sum?._sum.total ?? 0),
      };
    }),
  };
});
