import { route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { EXCEL_TYPE, productsXlsx } from "@/modules/products/excel";
import { productInclude, toProduct } from "@/modules/products/service";

/** All products that are turned on, in the same form as the import: change prices in Excel and put the file back. */
export const GET = route({ perm: "products.manage" }, async ({ user }) => {
  const rows = await db.product.findMany({
    where: { active: true },
    include: productInclude,
    orderBy: { name: "asc" },
  });
  const file = await productsXlsx(rows.map(toProduct));
  await logActivity({
    user,
    action: "product.export",
    entity: "product",
    summary: `Downloaded ${rows.length} products`,
  });
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": EXCEL_TYPE, "Content-Disposition": 'attachment; filename="products.xlsx"' },
  });
});
