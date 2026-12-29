import { route, query } from "@/lib/api";
import { db } from "@/lib/db";
import { branchScope, can } from "@/lib/auth";
import { searchDigits } from "@/lib/phone";
import { hasText } from "@/lib/same-text";
import { fullName } from "@/modules/products/rules";
import { searchProducts } from "@/modules/products/service";
import { hideSuperAdmin } from "@/modules/workers/service";

// Quick search on every page. Answers while you type.
export const GET = route({}, async ({ req, user }) => {
  const q = (query(req).get("q") ?? "").trim();
  if (q.length < 2) return { workers: [], products: [] };
  const digits = searchDigits(q);
  const isPhone = digits.length >= 4 && /^\+?[\d\s-]+$/.test(q);
  const workers = can(user, "users.view")
    ? await db.user.findMany({
        where: {
          ...branchScope(user),
          ...hideSuperAdmin(user),
          ...(isPhone ? { phone: { contains: digits } } : { name: hasText(q) }),
        },
        take: 4,
        select: { id: true, name: true, phone: true },
      })
    : [];
  const ids = can(user, "products.view") ? await searchProducts(q, 6) : [];
  const found = await db.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, strength: true, generic: true, active: true },
  });
  const products = ids.flatMap((id) => found.filter((p) => p.id === id)).map((p) => ({ ...p, name: fullName(p) }));
  return { workers, products };
});
