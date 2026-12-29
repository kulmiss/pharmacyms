import { route } from "@/lib/api";
import { EXCEL_TYPE, productsXlsx } from "@/modules/products/excel";

/** The empty Excel form, with help and examples on the other pages. */
export const GET = route({ perm: "products.manage" }, async () => {
  const file = await productsXlsx([], { examples: true });
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": EXCEL_TYPE, "Content-Disposition": 'attachment; filename="products-form.xlsx"' },
  });
});
