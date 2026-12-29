import { route, fail } from "@/lib/api";
import { can, canSeeBranch } from "@/lib/auth";
import { db } from "@/lib/db";
import { fullName } from "@/modules/products/rules";
import { dayOf } from "@/modules/stock/rules";

export const GET = route({ perm: ["stock.receive", "buying.view"] }, async ({ user, params }) => {
  const d = await db.delivery.findUniqueOrThrow({
    where: { id: params.id },
    include: { lines: true, supplier: { select: { id: true, name: true } } },
  });
  if (!canSeeBranch(user, d.branchId)) fail(404, "Not found. It may have been removed. Please open the list again.");
  const seeCost = can(user, "costs.view");
  const products = new Map(
    (await db.product.findMany({ where: { id: { in: d.lines.map((l) => l.productId) } } })).map((p) => [p.id, p]),
  );
  return {
    delivery: {
      ...d,
      dueDate: dayOf(d.dueDate),
      total: seeCost ? Number(d.total) : null,
      paid: seeCost ? Number(d.paid) : null,
      lines: d.lines.map((l) => ({
        ...l,
        expiry: dayOf(l.expiry),
        name: fullName(products.get(l.productId)!),
        cost: seeCost ? Number(l.cost) : null,
        total: seeCost ? Number(l.total) : null,
      })),
    },
  };
});
