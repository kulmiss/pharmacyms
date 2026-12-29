import { route, body, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { SupplierReturnInput } from "@/modules/buying/rules";
import { returnToSupplier } from "@/modules/buying/service";
import { listBranch } from "@/modules/stock/branch";

type Line = { productId: string; batchId: string; name: string; batchNo: string; qty: number; cost: number };

export const GET = route({ perm: "buying.view", feature: "buying" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const supplierId = q.get("supplierId");
  const where = { ...(branchId ? { branchId } : {}), ...(supplierId ? { supplierId } : {}) };
  const [rows, total] = await Promise.all([
    db.supplierReturn.findMany({ where, orderBy: { number: "desc" }, skip, take }),
    db.supplierReturn.count({ where }),
  ]);
  const seeCost = can(user, "costs.view");
  const products = new Map(
    (
      await db.product.findMany({
        where: { id: { in: rows.flatMap((r) => (r.lines as Line[]).map((l) => l.productId)) } },
        include: { units: { orderBy: { size: "desc" } } },
      })
    ).map((p) => [p.id, p.units.map((u) => ({ name: u.name, size: u.size }))]),
  );
  return {
    total,
    returns: rows.map((r) => ({
      ...r,
      total: seeCost ? Number(r.total) : null,
      lines: (r.lines as Line[]).map((l) => ({
        ...l,
        cost: seeCost ? l.cost : null,
        units: products.get(l.productId) ?? [],
      })),
    })),
  };
});

export const POST = route({ perm: "buying.manage", feature: "buying", once: true }, async ({ req, user }) => {
  const r = await returnToSupplier(user, await body(req, SupplierReturnInput));
  return { return: { id: r.id, number: r.number } };
});
