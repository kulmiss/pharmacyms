import { route, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { dayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { roundTo } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { unitCount } from "@/lib/units";
import { fullName } from "@/modules/products/rules";
import { readOrder } from "@/modules/buying/service";
import { reportToPdf } from "@/modules/reports/export";

/** The order on paper, for the supplier. ?prices=1 also shows the buying prices. */
export const GET = route({ perm: "buying.view", feature: "buying" }, async ({ req, user, params }) => {
  const o = await readOrder(user, params.id);
  const s = await getSettings();
  const [products, branch] = await Promise.all([
    db.product.findMany({ where: { id: { in: o.lines.map((l) => l.productId) } } }),
    db.branch.findUniqueOrThrow({ where: { id: o.branchId } }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const prices = query(req).get("prices") === "1" && can(user, "costs.view");
  const day = dayKey(o.createdAt, user.timeZone);
  const rows = o.lines
    .map((l) => ({
      name: fullName(byId.get(l.productId)!),
      maker: byId.get(l.productId)!.maker,
      qty: unitCount(l.qty, l.unitName),
      ...(prices ? { cost: Number(l.cost), total: roundTo(l.qty * Number(l.cost), s.pharmacy.decimals) } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return reportToPdf(
    {
      type: `order-${o.number}`,
      title: `Order ${o.number} to ${o.supplier.name}`,
      note: [branch.address, branch.phone, o.note].filter(Boolean).join(" · "),
      from: day,
      to: day,
      today: day,
      timeZone: user.timeZone,
      branchName: branch.name,
      decimals: s.pharmacy.decimals,
      currency: s.pharmacy.currency,
      columns: [
        { key: "name", label: "Product" },
        { key: "maker", label: "Maker" },
        { key: "qty", label: "How many" },
        ...(prices
          ? [
              { key: "cost", label: "Price", type: "money" as const },
              { key: "total", label: "Together", type: "money" as const },
            ]
          : []),
      ],
      rows: prices
        ? [...rows, { name: "Total", total: rows.reduce((n, r) => n + ("total" in r ? r.total! : 0), 0), _total: true }]
        : rows,
    },
    s.branding.name,
    s.calendar,
  );
});
