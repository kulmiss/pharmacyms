import { z } from "zod";
import { route, body } from "@/lib/api";
import { db } from "@/lib/db";
import { ProductFields } from "@/modules/products/rules";
import { productInclude, saveProduct, setProductActive, toProduct } from "@/modules/products/service";

export const GET = route({ perm: "products.view" }, async ({ params }) => {
  const p = await db.product.findUniqueOrThrow({ where: { id: params.id }, include: productInclude });
  return { product: toProduct(p) };
});

/** The whole form. "seen" is the updatedAt that the person had on the screen: nobody writes over newer work. */
export const PUT = route({ perm: "products.manage" }, async ({ req, user, params }) => {
  const { product, seen } = await body(req, z.object({ product: ProductFields, seen: z.string().max(40) }));
  return { product: toProduct(await saveProduct(user, params.id, product, seen)) };
});

export const PATCH = route({ perm: "products.manage" }, async ({ req, user, params }) => {
  const { active } = await body(req, z.object({ active: z.boolean() }));
  return { product: toProduct(await setProductActive(user, params.id, active)) };
});
