import { route } from "@/lib/api";
import { db } from "@/lib/db";
import { listBranch } from "@/modules/stock/branch";

/** What we paid for this product before. The newest is on top. */
export const GET = route({ perm: "costs.view" }, async ({ user, params }) => {
  const branchId = listBranch(user, null);
  const rows = await db.deliveryLine.findMany({
    where: { productId: params.id, delivery: { kind: "BUY", ...(branchId ? { branchId } : {}) } },
    orderBy: [{ delivery: { at: "desc" } }, { id: "desc" }],
    take: 101,
    include: { delivery: { select: { at: true, number: true, supplier: { select: { id: true, name: true } } } } },
  });
  return {
    lines: rows.slice(0, 100).map((l, i) => {
      const one = Number(l.cost) / l.unitSize;
      const before = rows[i + 1] ? Number(rows[i + 1].cost) / rows[i + 1].unitSize : null;
      return {
        id: l.id,
        at: l.delivery.at,
        deliveryId: l.deliveryId,
        number: l.delivery.number,
        supplier: l.delivery.supplier,
        qty: l.qty,
        unitName: l.unitName,
        cost: Number(l.cost),
        /** 10 = the price went up 10%. null = nothing to compare with. */
        change: before ? Math.round(((one - before) / before) * 1000) / 10 : null,
      };
    }),
  };
});
