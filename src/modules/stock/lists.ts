// The lists of the stock: what is here, what expires, what is low, and what to buy.
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { dayKey, moveDay } from "@/lib/dates";
import { searchProducts } from "@/modules/products/service";
import { dayOf } from "./rules";

const { sql, join, empty } = Prisma;
const num = (v: unknown) => Number(v ?? 0);

export type StockShow = "" | "low" | "out" | "below" | "instock";
export const STOCK_SORTS = {
  name: sql`x.name`,
  qty: sql`x.qty`,
  expiry: sql`x.expiry`,
  value: sql`x.value`,
};

/**
 * Is this product low in this branch? Only when the branch has (or had) it. Never for a product or a branch that is
 * turned off: nobody buys for them. The report and the alerts count the same way.
 */
const LOW = sql`(p.active AND br.active AND coalesce(pl."lowStock", p."lowStock") > 0 AND b.qty <= coalesce(pl."lowStock", p."lowStock"))`;

type StockRow = {
  id: string;
  qty: bigint;
  value: unknown;
  expiry: Date | null;
  low: boolean;
  carried: boolean;
  total: bigint;
};

/** Every product with its stock in one branch, or in all branches together. */
export async function stockList(o: {
  branchId: string | null;
  q?: string;
  group?: string;
  show: StockShow;
  sort?: keyof typeof STOCK_SORTS;
  dir: "asc" | "desc";
  skip: number;
  take: number;
}) {
  const found = o.q ? await searchProducts(o.q) : null;
  if (found && !found.length) return { rows: [], total: 0 };
  const show = {
    "": empty,
    low: sql`AND x.low`,
    out: sql`AND x.carried AND x.qty <= 0`,
    below: sql`AND x.below`,
    instock: sql`AND x.qty > 0`,
  }[o.show];
  const order = o.sort
    ? sql`${STOCK_SORTS[o.sort]} ${o.dir === "asc" ? sql`ASC` : sql`DESC`} NULLS LAST, x.name, x.id`
    : found
      ? sql`array_position(${found}::text[], x.id)`
      : sql`x.name, x.id`;
  // One join of products and stock, and one count for each product. Before, two of them were joined: with 20,000 products
  // the database guessed wrong and the page took 10 seconds.
  const rows = await db.$queryRaw<StockRow[]>`
    WITH per AS (
      SELECT "productId", "branchId", sum(qty) AS qty, sum(greatest(qty, 0) * cost) AS value,
             min(expiry) FILTER (WHERE qty > 0) AS expiry, bool_or(qty < 0) AS below
      FROM "Batch" ${o.branchId ? sql`WHERE "branchId" = ${o.branchId}` : empty} GROUP BY 1, 2
    ), x AS (
      SELECT p.id, p.name, p.active, coalesce(sum(b.qty), 0) AS qty, coalesce(sum(b.value), 0) AS value,
             min(b.expiry) AS expiry, coalesce(bool_or(${LOW}), false) AS low, coalesce(bool_or(b.below), false) AS below,
             count(b."productId") > 0 AS carried
      FROM "Product" p LEFT JOIN per b ON b."productId" = p.id
      LEFT JOIN "Branch" br ON br.id = b."branchId"
      LEFT JOIN "ProductPlace" pl ON pl."productId" = p.id AND pl."branchId" = b."branchId"
      WHERE true ${found ? sql`AND p.id IN (${join(found)})` : empty} ${o.group ? sql`AND p."groupName" = ${o.group}` : empty}
      GROUP BY p.id
    )
    SELECT x.id, x.qty, x.value, x.expiry, x.low, x.carried, count(*) OVER () AS total
    FROM x WHERE (x.active OR x.qty <> 0) ${show}
    ORDER BY ${order} LIMIT ${o.take} OFFSET ${o.skip}`;
  const products = await db.product.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    include: { units: { orderBy: { size: "desc" } }, places: o.branchId ? { where: { branchId: o.branchId } } : false },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  return {
    total: num(rows[0]?.total),
    rows: rows.map((r) => {
      const p = byId.get(r.id)!;
      const place = (p as { places?: { shelf: string | null; lowStock: number | null }[] }).places?.[0];
      return {
        id: p.id,
        name: p.name,
        strength: p.strength,
        generic: p.generic,
        form: p.form,
        photoUrl: p.photoUrl,
        active: p.active,
        shelf: place?.shelf ?? p.shelf,
        lowStock: place?.lowStock ?? p.lowStock,
        units: p.units.map((u) => ({ name: u.name, size: u.size })),
        qty: num(r.qty),
        value: num(r.value),
        expiry: dayOf(r.expiry),
        low: r.low,
        carried: r.carried,
      };
    }),
  };
}

/** The money in the stock, at buying prices. */
export async function stockValue(branchId: string | null) {
  const [r] = await db.$queryRaw<{ value: unknown }[]>`
    SELECT sum(qty * cost) AS value FROM "Batch" WHERE qty > 0 ${branchId ? sql`AND "branchId" = ${branchId}` : empty}`;
  return num(r?.value);
}

// ---------- Expiry ----------

/** Batches that are expired, or expire in the next days. days = [30, 60, 90] from Settings. */
export async function expiryCounts(branchId: string | null, today: string, days: number[]) {
  const where = (more: Prisma.BatchWhereInput): Prisma.BatchWhereInput => ({
    ...(branchId ? { branchId } : {}),
    qty: { gt: 0 },
    ...more,
  });
  const date = (d: string) => new Date(`${d}T00:00:00Z`);
  const [expired, ...soon] = await Promise.all([
    db.batch.count({ where: where({ expiry: { lt: date(today) } }) }),
    ...days.map((n) =>
      db.batch.count({ where: where({ expiry: { gte: date(today), lte: date(moveDay(today, n)) } }) }),
    ),
  ]);
  return { expired, soon: days.map((n, i) => ({ days: n, count: soon[i] })) };
}

export async function expiryList(o: {
  branchId: string | null;
  today: string;
  /** null = expired already */
  days: number | null;
  q?: string;
  skip: number;
  take: number;
}) {
  const date = (d: string) => new Date(`${d}T00:00:00Z`);
  const where: Prisma.BatchWhereInput = {
    ...(o.branchId ? { branchId: o.branchId } : {}),
    qty: { gt: 0 },
    expiry: o.days === null ? { lt: date(o.today) } : { gte: date(o.today), lte: date(moveDay(o.today, o.days)) },
    ...(o.q ? { productId: { in: await searchProducts(o.q) } } : {}),
  };
  const [batches, total] = await Promise.all([
    db.batch.findMany({
      where,
      include: { product: { include: { units: { orderBy: { size: "desc" } } } } },
      orderBy: [{ expiry: "asc" }, { id: "asc" }],
      skip: o.skip,
      take: o.take,
    }),
    db.batch.count({ where }),
  ]);
  return { batches, total };
}

// ---------- What to buy ----------

const LOOK_BACK = 30;
/** Enough for this many days after the next delivery. */
export const COVER_DAYS = 30;

type NeedRow = { id: string; qty: bigint; low: number; sold: bigint; days: number; coming: bigint };
export type Need = { stock: number; low: number; soldPerDay: number; coming: number; buy: number };

/** How many to buy: enough for 30 days of sales and the lowest stock, minus what is here and what is coming. */
export function toBuy(n: { stock: number; low: number; soldPerDay: number; coming: number }) {
  const here = Math.max(0, n.stock) + n.coming;
  const isLow = n.low > 0 && here <= n.low;
  const soonGone = n.soldPerDay > 0 && here < n.soldPerDay * 7;
  if (!isLow && !soonGone) return 0;
  return Math.max(0, Math.ceil(n.soldPerDay * COVER_DAYS) + n.low - here);
}

export async function buyList(branchId: string, timeZone: string) {
  const today = dayKey(new Date(), timeZone);
  const rows = await db.$queryRaw<NeedRow[]>`
    WITH st AS (
      SELECT "productId", sum(qty) FILTER (WHERE expiry IS NULL OR expiry >= ${today}::date) AS qty, min("createdAt") AS since
      FROM "Batch" WHERE "branchId" = ${branchId} GROUP BY 1
    ), sold AS (
      SELECT "productId", -sum(qty) AS n FROM "StockMove"
      WHERE "branchId" = ${branchId} AND kind IN ('SALE', 'CANCEL', 'RETURN') AND at > now() - make_interval(days => ${LOOK_BACK}::int)
      GROUP BY 1
    ), coming AS (
      SELECT "productId", sum(n) AS n FROM (
        SELECT l."productId", greatest(l.qty * l."unitSize" - l."gotBase", 0) AS n
        FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o.id = l."orderId"
        WHERE o."branchId" = ${branchId} AND o.status IN ('ORDERED', 'PART')
        UNION ALL
        SELECT l."productId", l.qty FROM "TransferLine" l JOIN "Transfer" t ON t.id = l."transferId"
        WHERE t."toBranchId" = ${branchId} AND t.status = 'SENT'
      ) c GROUP BY 1
    )
    SELECT p.id, coalesce(st.qty, 0) AS qty, coalesce(pl."lowStock", p."lowStock") AS low, coalesce(sold.n, 0) AS sold,
           least(${LOOK_BACK}::int, greatest(1, ceil(extract(epoch FROM now() - st.since) / 86400)))::int AS days,
           coalesce(coming.n, 0) AS coming
    FROM st JOIN "Product" p ON p.id = st."productId" AND p.active
    LEFT JOIN "ProductPlace" pl ON pl."productId" = p.id AND pl."branchId" = ${branchId}
    LEFT JOIN sold ON sold."productId" = p.id LEFT JOIN coming ON coming."productId" = p.id`;
  const needs = rows.flatMap((r): (Need & { id: string })[] => {
    const n = {
      stock: num(r.qty),
      low: num(r.low),
      soldPerDay: Math.max(0, num(r.sold)) / r.days,
      coming: num(r.coming),
    };
    const buy = toBuy(n);
    return buy ? [{ id: r.id, ...n, buy }] : [];
  });
  const products = await db.product.findMany({
    where: { id: { in: needs.map((n) => n.id) } },
    include: { units: { orderBy: { size: "desc" } } },
    orderBy: { name: "asc" },
  });
  const byId = new Map(needs.map((n) => [n.id, n]));
  return products.map((p) => ({ ...p, need: byId.get(p.id)! }));
}
