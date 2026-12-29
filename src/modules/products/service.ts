import type { Prisma } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, type CurrentUser } from "@/lib/auth";
import { diff, logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { isOurFile } from "@/lib/storage";
import { toNum } from "@/lib/money";
import { likeText, sameText } from "@/lib/same-text";
import { fullName, plain, priceProblem, sameKey, searchTextOf, type ProductInput } from "./rules";

export const productInclude = { units: { orderBy: { size: "desc" as const } } };
type Tx = Prisma.TransactionClient;
type Row = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

/** Prices as numbers, for the screen. */
export function toProduct(p: Row) {
  return {
    ...p,
    searchText: undefined,
    taxPercent: p.taxPercent === null ? null : toNum(p.taxPercent),
    units: p.units.map((u) => ({ ...u, price: toNum(u.price) })),
  };
}

const NO_PRICE_RIGHT = "You are not allowed to set prices. Leave the price as it is. The owner can change it.";

/** Makes a new product (id = null) or changes one. "seen" = the time of the version that was on the screen. */
export async function saveProduct(user: CurrentUser, id: string | null, data: ProductInput, seen?: string) {
  const { pharmacy } = await getSettings();
  const wrong = priceProblem(data.units, pharmacy.decimals);
  if (wrong) fail(400, wrong, "units");
  if (data.photoUrl && !isOurFile(data.photoUrl)) fail(400, "Bad photo. Please take the photo again.");
  const { units, ...boxes } = data;
  const saved = await db.$transaction(async (tx) => {
    // One line for all: two saves of the same new product at the same moment make one product, not two.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('product-save'))`;
    if (id) await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;
    const before = id ? await tx.product.findUniqueOrThrow({ where: { id }, include: productInclude }) : null;
    if (before && seen && before.updatedAt.toISOString() !== seen)
      fail(409, "Someone else changed this product a moment ago. Please close this window and open it again.");
    await checkSame(tx, id, data);
    await checkBarcodes(tx, id, data);
    const productId = await writeProduct(tx, user, before, { ...boxes, units });
    return {
      before,
      after: await tx.product.findUniqueOrThrow({ where: { id: productId }, include: productInclude }),
    };
  });
  await logSaved(user, saved.before, saved.after);
  return saved.after;
}

/** Writes a checked product with its units and price changes. Also used by the Excel import. */
export async function writeProduct(tx: Tx, user: CurrentUser, before: Row | null, data: ProductInput) {
  const { units, ...boxes } = data;
  const fields = { ...boxes, searchText: searchTextOf(boxes) };
  const { id } = before
    ? await tx.product.update({ where: { id: before.id }, data: fields })
    : await tx.product.create({ data: fields });
  await saveUnits(tx, user, id, before, units);
  return id;
}

async function checkSame(tx: Tx, id: string | null, data: ProductInput) {
  const near = await tx.product.findMany({
    where: { id: id ? { not: id } : undefined, name: sameText(data.name) },
    select: { name: true, strength: true, form: true, maker: true, active: true },
  });
  const same = near.find((p) => sameKey(p) === sameKey(data));
  if (same)
    fail(
      400,
      same.active
        ? "This product is already in the list (same name, strength, form and maker)."
        : "This product is already in the list, but it is turned off. Open it and turn it on.",
      "name",
    );
}

async function checkBarcodes(tx: Tx, id: string | null, data: ProductInput) {
  const codes = data.units.flatMap((u) => (u.barcode ? [u.barcode] : []));
  if (!codes.length) return;
  const taken = await tx.productUnit.findFirst({
    where: { barcode: { in: codes }, productId: id ? { not: id } : undefined },
    include: { product: { select: { name: true, strength: true } } },
  });
  if (taken) fail(400, `The barcode ${taken.barcode} is already on "${fullName(taken.product)}".`, "barcode");
}

async function saveUnits(
  tx: Tx,
  user: CurrentUser,
  productId: string,
  before: Row | null,
  units: ProductInput["units"],
) {
  const old = new Map((before?.units ?? []).map((u) => [u.id, u]));
  if (units.some((u) => u.id && !old.has(u.id)))
    fail(409, "Someone else changed the units of this product. Please open it again.");
  // The stock is counted in the smallest unit. With stock, another smallest unit would make all numbers wrong.
  const smallest = before?.units.find((u) => u.size === 1);
  if (smallest && units.find((u) => u.size === 1)?.id !== smallest.id && (await wasUsed(tx, productId)))
    fail(400, smallestStays(smallest.name), "units");
  const mayPrice = can(user, "prices.manage");
  const changes: Prisma.PriceChangeCreateManyInput[] = [];
  const note = (unitName: string, oldPrice: number | null, newPrice: number | null) =>
    changes.push({ productId, unitName, oldPrice, newPrice, userId: user.id, userName: user.name });

  const keep = new Set(units.flatMap((u) => (u.id ? [u.id] : [])));
  const gone = [...old.values()].filter((u) => !keep.has(u.id));
  for (const u of gone) if (toNum(u.price)) note(u.name, toNum(u.price), null);
  if (gone.length) await tx.productUnit.deleteMany({ where: { id: { in: gone.map((u) => u.id) } } });
  // First out of the way, then the new names, sizes and barcodes: two units can change places.
  if (keep.size)
    await tx.$executeRaw`UPDATE "ProductUnit" SET name = '~' || id, size = size + 100000000, barcode = NULL WHERE "productId" = ${productId}`;
  for (const { id, ...u } of units) {
    const was = id ? toNum(old.get(id)!.price) : null;
    if (u.price !== (was ?? 0)) {
      if (!mayPrice) fail(403, NO_PRICE_RIGHT, "units");
      note(u.name, was || null, u.price);
    }
    if (id) await tx.productUnit.update({ where: { id }, data: u });
    else await tx.productUnit.create({ data: { ...u, productId } });
  }
  if (changes.length) await tx.priceChange.createMany({ data: changes });
}

export const smallestStays = (name: string) =>
  `The stock of this product is counted in "${name}". So "${name}" must stay the smallest unit. Do you need a smaller one? Please make a new product.`;

/** Was this product in stock or sold one time? */
export async function wasUsed(tx: Tx, productId: string) {
  return !!(
    (await tx.batch.findFirst({ where: { productId }, select: { id: true } })) ??
    (await tx.saleLine.findFirst({ where: { productId }, select: { id: true } })) ??
    (await tx.purchaseOrderLine.findFirst({ where: { productId }, select: { id: true } }))
  );
}

const forLog = (p: Row) => {
  const { units, searchText: _, createdAt: _c, updatedAt: _u, ...rest } = toProduct(p);
  return {
    ...rest,
    units: units.map((u) => `${u.name} (${u.size})${u.sell ? "" : ", not for customers"}: ${u.price}`),
  };
};

async function logSaved(user: CurrentUser, before: Row | null, after: Row) {
  const name = fullName(after);
  if (!before)
    return logActivity({
      user,
      action: "product.create",
      entity: "product",
      entityId: after.id,
      summary: `Added product ${name}`,
      after: forLog(after),
    });
  const d = diff(forLog(before), forLog(after));
  if (d.changed)
    await logActivity({
      user,
      action: "product.update",
      entity: "product",
      entityId: after.id,
      summary: `Changed product ${name}`,
      before: d.before,
      after: d.after,
    });
}

/** Turn a product off (nobody can sell it) or on. It is never deleted: old sales need it. */
export async function setProductActive(user: CurrentUser, id: string, active: boolean) {
  const p = await db.product.update({ where: { id }, data: { active }, include: productInclude });
  await logActivity({
    user,
    action: active ? "product.turn_on" : "product.turn_off",
    entity: "product",
    entityId: id,
    summary: `Turned ${active ? "on" : "off"} product ${fullName(p)}`,
  });
  return p;
}

/**
 * The ids of the products for a search text. First: every word is in the names, or it is a barcode.
 * Nothing found: also words with typing mistakes ("paracetmol").
 */
export async function searchProducts(q: string, limit = 2000): Promise<string[]> {
  const words = plain(q).split(" ").filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const likes = words.map(likeText);
  const exact = await db.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM "Product" p
    WHERE p."searchText" LIKE ALL(${likes})
       OR EXISTS (SELECT 1 FROM "ProductUnit" u WHERE u."productId" = p.id AND u.barcode = ${q.trim()})
    ORDER BY (p."searchText" LIKE ${likeText(words[0]).slice(1)}) DESC, p.name, p.id LIMIT ${limit}`;
  if (exact.length) return exact.map((r) => r.id);
  if (words.join("").length < 4) return [];
  // Short words and numbers ("500") must be right. In a longer word some letters can be wrong.
  const sure = words.filter((w) => w.length < 4 || /\d/.test(w)).map(likeText);
  const loose = words.filter((w) => w.length >= 4 && !/\d/.test(w));
  if (!loose.length) return [];
  const near = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM (
      SELECT p.id, p.name, (SELECT min(word_similarity(w, p."searchText")) FROM unnest(${loose}::text[]) w) AS near
      FROM "Product" p WHERE p."searchText" LIKE ALL(${sure.length ? sure : ["%"]})
    ) x WHERE near >= 0.45 ORDER BY near DESC, name, id LIMIT ${Math.min(limit, 50)}`;
  return near.map((r) => r.id);
}
