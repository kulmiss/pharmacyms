import { route, body } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { fullName } from "@/modules/products/rules";
import { OrderInput } from "@/modules/buying/rules";
import { readOrder, saveOrder } from "@/modules/buying/service";

export const GET = route({ perm: ["buying.view", "stock.receive"], feature: "buying" }, async ({ user, params }) => {
  // The raw lines have the buying prices, so they do not go out with the order.
  const { lines: raw, supplier, ...order } = await readOrder(user, params.id);
  const seeCost = can(user, "costs.view");
  const [products, deliveries] = await Promise.all([
    db.product.findMany({
      where: { id: { in: raw.map((l) => l.productId) } },
      include: { units: { orderBy: { size: "desc" } } },
    }),
    db.delivery.findMany({
      where: { orderId: order.id },
      orderBy: { number: "asc" },
      select: { id: true, number: true, at: true, billNo: true, userName: true },
    }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  return {
    order: { ...order, supplier: { id: supplier.id, name: supplier.name, phone: supplier.phone } },
    deliveries,
    lines: raw
      .map((l) => {
        const p = byId.get(l.productId)!;
        return {
          ...l,
          cost: seeCost ? Number(l.cost) : null,
          name: fullName(p),
          product: {
            id: p.id,
            name: p.name,
            strength: p.strength,
            kind: p.kind,
            units: p.units.map((u) => ({ ...u, price: Number(u.price) })),
          },
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
});

/** Changes an order. Only when nothing of it came yet. */
export const PUT = route({ perm: "buying.manage", feature: "buying" }, async ({ req, user, params }) => {
  const o = await saveOrder(user, await body(req, OrderInput), params.id);
  return { order: { id: o.id, number: o.number } };
});
