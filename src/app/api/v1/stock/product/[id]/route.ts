import { z } from "zod";
import { route, body, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { fullName } from "@/modules/products/rules";
import { listBranch, workBranch } from "@/modules/stock/branch";
import { lastCosts } from "@/modules/stock/deliveries";
import { toBatch } from "@/modules/stock/move";

/** All batches of one product, and its own shelf and lowest stock in each branch. */
export const GET = route({ perm: "stock.view" }, async ({ req, user, params }) => {
  const branchId = listBranch(user, query(req).get("branchId"));
  const where = { productId: params.id, ...(branchId ? { branchId } : {}) };
  const seeCost = can(user, "costs.view");
  const [batches, places, last] = await Promise.all([
    db.batch.findMany({ where: { ...where, qty: { not: 0 } }, orderBy: [{ expiry: "asc" }, { id: "asc" }] }),
    db.productPlace.findMany({ where }),
    seeCost ? lastCosts(db, [params.id], branchId ?? user.branchId ?? "") : null,
  ]);
  return {
    batches: batches.map((b) => toBatch(b, seeCost)),
    places,
    /** The last buying price of one smallest unit. null = never bought, or this person may not see it. */
    lastCost: last?.get(params.id) ?? null,
  };
});

const Place = z.object({
  branchId: z.string().nullish(),
  shelf: z.string().trim().max(40, "The shelf place is too long (40 letters max).").nullish(),
  lowStock: z
    .number({ message: "Please type the lowest stock as a number." })
    .int("The lowest stock must be a whole number.")
    .min(0, "The lowest stock cannot be less than 0.")
    .max(1_000_000_000, "The lowest stock is too big.")
    .nullish(),
});

/** The shelf and the lowest stock of this product in one branch. null = the same as in the product. Not sent = no change. */
export const PUT = route({ perm: "products.manage" }, async ({ req, user, params }) => {
  const data = await body(req, Place);
  const branchId = await workBranch(user, data.branchId);
  const p = await db.product.findUniqueOrThrow({ where: { id: params.id } });
  const key = { productId_branchId: { productId: p.id, branchId } };
  const before = await db.productPlace.findUnique({ where: key });
  const values = {
    shelf: data.shelf === undefined ? (before?.shelf ?? null) : data.shelf || null,
    lowStock: data.lowStock === undefined ? (before?.lowStock ?? null) : data.lowStock,
  };
  const place = await db.productPlace.upsert({
    where: key,
    create: { productId: p.id, branchId, ...values },
    update: values,
  });
  await db.product.update({ where: { id: p.id }, data: { updatedAt: new Date() } }); // the counters load it again
  await logActivity({
    user,
    action: "product.place",
    entity: "product",
    entityId: p.id,
    branchId,
    summary: `Changed shelf or lowest stock of ${fullName(p)}`,
    before: { shelf: before?.shelf ?? null, lowStock: before?.lowStock ?? null },
    after: values,
  });
  return { place };
});
