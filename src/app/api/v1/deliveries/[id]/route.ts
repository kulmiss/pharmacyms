import { route, body, fail } from "@/lib/api";
import { can, canSeeBranch } from "@/lib/auth";
import { db } from "@/lib/db";
import { fullName } from "@/modules/products/rules";
import { BillInput } from "@/modules/buying/rules";
import { correctBill } from "@/modules/buying/service";
import { dayOf } from "@/modules/stock/rules";

export const GET = route({ perm: ["stock.receive", "buying.view"] }, async ({ user, params }) => {
  const d = await db.delivery.findUniqueOrThrow({
    where: { id: params.id },
    include: { lines: true, supplier: { select: { id: true, name: true } } },
  });
  if (!canSeeBranch(user, d.branchId)) fail(404, "Not found. It may have been removed. Please open the list again.");
  const seeCost = can(user, "costs.view");
  const products = new Map(
    (
      await db.product.findMany({
        where: { id: { in: d.lines.map((l) => l.productId) } },
        include: { units: { orderBy: { size: "desc" } } },
      })
    ).map((p) => [p.id, p]),
  );
  const now = new Map(
    (await db.batch.findMany({ where: { id: { in: d.lines.map((l) => l.batchId) } } })).map((b) => [b.id, b.qty]),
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
        units: products.get(l.productId)!.units.map((u) => ({ name: u.name, size: u.size })),
        /** How many of this batch are still in stock. */
        now: now.get(l.batchId) ?? 0,
        cost: seeCost ? Number(l.cost) : null,
        total: seeCost ? Number(l.total) : null,
      })),
    },
  };
});

/** Corrects the supplier, the bill number, the last day to pay and the buying prices. */
export const PATCH = route({ perm: "buying.manage" }, async ({ req, user, params }) => {
  if (!can(user, "costs.view")) fail(403, "You are not allowed to see buying prices.");
  await correctBill(user, params.id, await body(req, BillInput));
});
