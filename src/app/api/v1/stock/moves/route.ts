import { route, query, dayParam } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { fullName } from "@/modules/products/rules";
import { searchProducts } from "@/modules/products/service";
import { listBranch } from "@/modules/stock/branch";
import { dayOf, MOVE_KINDS, type MoveKind } from "@/modules/stock/rules";

/** Every change of the stock: who, when, why and how much. */
export const GET = route({ perm: "stock.view" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  const kind = q.get("kind") as MoveKind | null;
  const search = q.get("q")?.trim();
  const productId = q.get("productId");
  const where = {
    ...(branchId ? { branchId } : {}),
    ...(productId ? { productId } : search ? { productId: { in: await searchProducts(search) } } : {}),
    ...(kind && Object.hasOwn(MOVE_KINDS, kind) ? { kind } : {}),
    ...(from || to ? { at: { gte: from, lte: to } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.stockMove.findMany({
      where,
      include: {
        batch: {
          select: {
            batchNo: true,
            expiry: true,
            product: {
              select: {
                name: true,
                strength: true,
                units: { select: { name: true, size: true }, orderBy: { size: "desc" } },
              },
            },
          },
        },
      },
      orderBy: { id: "desc" },
      skip,
      take,
    }),
    db.stockMove.count({ where }),
  ]);
  return {
    total,
    moves: rows.map((m) => ({
      id: String(m.id),
      at: m.at,
      branchId: m.branchId,
      productId: m.productId,
      product: fullName(m.batch.product),
      units: m.batch.product.units,
      batchNo: m.batch.batchNo,
      expiry: dayOf(m.batch.expiry),
      kind: m.kind as MoveKind,
      qty: m.qty,
      after: m.after,
      reason: m.reason,
      userName: m.userName,
    })),
  };
});
