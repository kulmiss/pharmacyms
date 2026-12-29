import type { Prisma } from "@prisma/client";
import { route, body, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { hasText } from "@/lib/same-text";
import { OrderInput } from "@/modules/buying/rules";
import { saveOrder } from "@/modules/buying/service";
import { listBranch } from "@/modules/stock/branch";

/** show = "open" (products still come), "" all */
export const GET = route({ perm: ["buying.view", "stock.receive"], feature: "buying" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const search = q.get("q")?.trim();
  const supplierId = q.get("supplierId");
  const where: Prisma.PurchaseOrderWhereInput = {
    ...(branchId ? { branchId } : {}),
    ...(supplierId ? { supplierId } : {}),
    ...(q.get("show") === "open" ? { status: { in: ["ORDERED", "PART"] } } : {}),
    ...(search
      ? {
          OR: [
            { supplier: { name: hasText(search) } },
            ...(/^\d{1,9}$/.test(search) ? [{ number: Number(search) }] : []),
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.purchaseOrder.findMany({
      where,
      orderBy: { number: "desc" },
      skip,
      take,
      include: { supplier: { select: { id: true, name: true } }, lines: { select: { qty: true, cost: true } } },
    }),
    db.purchaseOrder.count({ where }),
  ]);
  const seeCost = can(user, "costs.view");
  return {
    total,
    orders: rows.map(({ lines, ...o }) => ({
      ...o,
      lines: lines.length,
      total: seeCost ? lines.reduce((n, l) => n + l.qty * Number(l.cost), 0) : null,
    })),
  };
});

export const POST = route({ perm: "buying.manage", feature: "buying", once: true }, async ({ req, user }) => {
  const o = await saveOrder(user, await body(req, OrderInput));
  return { order: { id: o.id, number: o.number } };
});
