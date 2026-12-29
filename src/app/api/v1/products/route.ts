import type { Prisma } from "@prisma/client";
import { route, body, query } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { KIND_KEYS, ProductFields, type Kind } from "@/modules/products/rules";
import { productInclude, saveProduct, searchProducts, toProduct } from "@/modules/products/service";

const SORTS: Record<string, (d: "asc" | "desc") => Prisma.ProductOrderByWithRelationInput> = {
  name: (d) => ({ name: d }),
  group: (d) => ({ groupName: d }),
  maker: (d) => ({ maker: d }),
  shelf: (d) => ({ shelf: d }),
  changed: (d) => ({ updatedAt: d }),
};

export const GET = route({ perm: "products.view" }, async ({ req }) => {
  const q = query(req);
  const { page, take, skip, sort } = pageArgs(q, SORTS);
  const search = q.get("q")?.trim() ?? "";
  const kind = q.get("kind") as Kind | null;
  const show = q.get("show") ?? "";
  const found = search ? await searchProducts(search) : null;
  const where: Prisma.ProductWhereInput = {
    ...(found ? { id: { in: found } } : {}),
    ...(kind && KIND_KEYS.includes(kind) ? { kind } : {}),
    ...(q.get("group") ? { groupName: q.get("group")! } : {}),
    active: show !== "off",
    ...(show === "paper" ? { needsPaper: true } : {}),
    ...(show === "noprice" ? { units: { some: { sell: true, price: 0 } } } : {}),
  };
  if (found && !sort) {
    // The best answers first: the order of the search.
    const ok = new Set((await db.product.findMany({ where, select: { id: true } })).map((p) => p.id));
    const ids = found.filter((id) => ok.has(id));
    const rows = await db.product.findMany({
      where: { id: { in: ids.slice(skip, skip + take) } },
      include: productInclude,
    });
    const at = new Map(ids.map((id, i) => [id, i]));
    rows.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
    return { products: rows.map(toProduct), total: ids.length, page };
  }
  const [rows, total] = await Promise.all([
    db.product.findMany({
      where,
      include: productInclude,
      orderBy: [sort ?? { name: "asc" }, { id: "asc" }],
      skip,
      take,
    }),
    db.product.count({ where }),
  ]);
  return { products: rows.map(toProduct), total, page };
});

export const POST = route({ perm: "products.manage", once: true }, async ({ req, user }) => {
  const data = await body(req, ProductFields);
  return { product: toProduct(await saveProduct(user, null, data)) };
});
