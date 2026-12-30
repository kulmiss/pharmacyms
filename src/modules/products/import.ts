// Puts the lines of an Excel file in the product list. First a check with all mistakes, then the save.
import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { breathe } from "@/lib/lines";
import { toNum } from "@/lib/money";
import { many } from "@/lib/plural";
import { getSettings } from "@/lib/settings";
import { readProducts, type ReadRow, type RowProblem } from "./excel";
import { plain, ProductFields, sameKey, searchTextOf, type ProductInput } from "./rules";
import { productInclude, smallestStays, wasUsed, writeProduct } from "./service";

type Existing = Awaited<ReturnType<typeof loadAll>>[number];
const loadAll = () => db.product.findMany({ include: productInclude });

type Change = { row: number; old: Existing; next: ProductInput };

/** The product as it will be: what is in the file, and the old value where the cell is empty. */
function merge(old: Existing, r: ReadRow): ProductInput {
  const has = (k: string) => r.given.has(k);
  const p = r.product;
  const units = p.units.map((u, i) => {
    const was = old.units.find((x) => plain(x.name) === plain(u.name));
    const n = i + 1;
    return {
      ...u,
      id: was?.id,
      price: has(`price${n}`) || !was ? u.price : toNum(was.price),
      sell: has(`sell${n}`) || !was ? u.sell : was.sell,
      barcode: has(`barcode${n}`) || !was ? u.barcode : was.barcode,
    };
  });
  return {
    kind: has("kind") ? p.kind : (old.kind as ProductInput["kind"]),
    name: p.name,
    generic: has("generic") ? p.generic : old.generic,
    brand: has("brand") ? p.brand : old.brand,
    strength: p.strength || old.strength,
    form: p.form || old.form,
    groupName: has("groupName") ? p.groupName : old.groupName,
    maker: p.maker || old.maker,
    shelf: has("shelf") ? p.shelf : old.shelf,
    needsPaper: has("needsPaper") ? p.needsPaper : old.needsPaper,
    taxPercent: has("taxPercent") ? p.taxPercent : old.taxPercent === null ? null : toNum(old.taxPercent),
    lowStock: has("lowStock") ? p.lowStock : old.lowStock,
    photoUrl: old.photoUrl,
    units,
  };
}

const asInput = (old: Existing): ProductInput => ({
  kind: old.kind as ProductInput["kind"],
  name: old.name,
  generic: old.generic,
  brand: old.brand,
  strength: old.strength,
  form: old.form,
  groupName: old.groupName,
  maker: old.maker,
  shelf: old.shelf,
  needsPaper: old.needsPaper,
  taxPercent: old.taxPercent === null ? null : toNum(old.taxPercent),
  lowStock: old.lowStock,
  photoUrl: old.photoUrl,
  units: old.units.map((u) => ({
    name: u.name,
    size: u.size,
    price: toNum(u.price),
    sell: u.sell,
    barcode: u.barcode,
    id: u.id,
  })),
});
/** The same units, only another price or "customers can buy it". Then many products can be saved together. */
const sameUnits = (a: ProductInput, b: ProductInput) => {
  const text = (p: ProductInput) => JSON.stringify(p.units.map((u) => [u.id, u.name, u.size, u.barcode]).sort());
  return text(a) === text(b);
};
const same = (a: ProductInput, b: ProductInput) => {
  const text = (p: ProductInput) =>
    JSON.stringify({ ...p, units: p.units.map((u) => [u.id, u.name, u.size, u.price, u.sell, u.barcode]) });
  return text(a) === text(b);
};

async function plan(user: CurrentUser, file: Buffer) {
  const { pharmacy } = await getSettings();
  const read = await readProducts(file, pharmacy.decimals);
  const all = await loadAll();
  const seen = { count: all.length, newest: all.reduce((n, p) => Math.max(n, p.updatedAt.getTime()), 0) };
  const byKey = new Map(all.map((p) => [sameKey(p), p]));
  const codeOf = new Map(all.flatMap((p) => p.units.flatMap((u) => (u.barcode ? [[u.barcode, p] as const] : []))));
  const mayPrice = can(user, "prices.manage");
  const problems: RowProblem[] = [...read.problems];
  const fresh: ReadRow[] = [];
  const change: Change[] = [];
  let unchanged = 0;
  for (const r of read.rows) {
    const old = byKey.get(sameKey(r.product));
    const next = old ? merge(old, r) : r.product;
    const bad = (column: string, text: string) => problems.push({ row: r.row, column, text });
    const count = problems.length;
    for (const [i, u] of next.units.entries()) {
      const owner = u.barcode ? codeOf.get(u.barcode) : undefined;
      if (owner && owner.id !== old?.id) bad(`Barcode of unit ${i + 1}`, `This barcode is already on "${owner.name}".`);
      const was = old?.units.find((x) => x.id === u.id);
      if (!mayPrice && u.price !== (was ? toNum(was.price) : 0))
        bad(`Price of unit ${i + 1}`, "You are not allowed to set prices. Leave the price empty.");
    }
    // The old values of empty cells and the new ones must be right together.
    if (old && problems.length === count) {
      const wrong = ProductFields.safeParse(next).error?.issues[0];
      if (wrong) bad(wrong.path[0] === "units" ? "Unit 1" : "Name", wrong.message);
      // A short list with only "pill" and its price took away the box and the strip, and their prices.
      const lost = old.units.filter((u) => !next.units.some((x) => x.id === u.id));
      const smallest = old.units.find((u) => u.size === 1);
      if (next.units.length < old.units.length)
        bad(
          "Unit 1",
          `This product also has the unit "${lost[0].name}". Please put all its units in the file. To take a unit away, open the product in the system.`,
        );
      else if (smallest && next.units.find((u) => u.size === 1)?.id !== smallest.id && (await wasUsed(db, old.id)))
        bad("Unit 1", smallestStays(smallest.name));
    }
    if (problems.length > count) continue;
    if (!old) fresh.push(r);
    else if (same(next, asInput(old))) unchanged++;
    else change.push({ row: r.row, old, next });
  }
  problems.sort((a, b) => a.row - b.row);
  return { total: read.total, unknown: read.unknown, problems, fresh, change, unchanged, seen };
}

/** What will happen with this file. Nothing is saved. */
export async function checkImport(user: CurrentUser, file: Buffer) {
  const p = await plan(user, file);
  return {
    total: p.total,
    /** Columns that the system does not know. Their cells are not used. */
    unknown: p.unknown,
    fresh: p.fresh.length,
    change: p.change.length,
    unchanged: p.unchanged,
    badRows: new Set(p.problems.map((x) => x.row)).size,
    problems: p.problems.slice(0, 500),
    sample: p.fresh.slice(0, 5).map((r) => ({
      row: r.row,
      name: r.product.name,
      strength: r.product.strength,
      units: r.product.units.map((u) => ({ name: u.name, size: u.size, price: u.price })),
    })),
  };
}

/** Changes many products at once. One by one, 19,000 new prices took more than 2 minutes. */
async function changeMany(tx: Prisma.TransactionClient, user: CurrentUser, list: Change[]) {
  const boxes = list.map(({ old, next: { units: _, ...b } }) => ({ id: old.id, ...b, searchText: searchTextOf(b) }));
  await tx.$executeRaw`
    UPDATE "Product" p SET kind = n.kind, name = n.name, generic = n.generic, brand = n.brand, strength = n.strength,
      form = n.form, "groupName" = n."groupName", maker = n.maker, shelf = n.shelf, "photoUrl" = n."photoUrl",
      "needsPaper" = n."needsPaper", "taxPercent" = n."taxPercent", "lowStock" = n."lowStock",
      "searchText" = n."searchText", "updatedAt" = ${new Date().toISOString().slice(0, -1)}::timestamp
    FROM jsonb_populate_recordset(NULL::"Product", ${JSON.stringify(boxes)}::jsonb) n WHERE p.id = n.id`;
  const units = list.flatMap(({ old, next }) =>
    next.units.flatMap((u) => {
      const was = old.units.find((x) => x.id === u.id)!;
      return toNum(was.price) === u.price && was.sell === u.sell
        ? []
        : [{ id: u.id, productId: old.id, name: u.name, sell: u.sell, price: u.price, was: toNum(was.price) }];
    }),
  );
  await tx.$executeRaw`
    UPDATE "ProductUnit" u SET price = n.price, sell = n.sell
    FROM jsonb_populate_recordset(NULL::"ProductUnit", ${JSON.stringify(units)}::jsonb) n WHERE u.id = n.id`;
  await tx.priceChange.createMany({
    data: units
      .filter((u) => u.price !== u.was)
      .map((u) => ({
        productId: u.productId,
        unitName: u.name,
        oldPrice: u.was || null,
        newPrice: u.price,
        userId: user.id,
        userName: user.name,
      })),
  });
}

type SaveOpts = { change: boolean; skipBad: boolean };
/** Saves the good lines, all together or nothing. change = also change products that are in the list already. */
export async function saveImport(user: CurrentUser, file: Buffer, opts: SaveOpts) {
  const good = async () => {
    const p = await plan(user, file);
    if (p.problems.length && !opts.skipBad) fail(400, "This file has mistakes. Please check it again.");
    const change = opts.change ? p.change : [];
    if (!p.fresh.length && !change.length) fail(400, "There is nothing to save in this file.");
    return { ...p, change };
  };
  let p = await good();
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('product-save'))`;
      // Someone saved a product while this file was checked: check again, so nothing is there two times.
      const now = await tx.product.aggregate({ _count: true, _max: { updatedAt: true } });
      const then = p.seen;
      // While we hold this lock nobody else saves a product, so the second check is always right.
      if (now._count !== then.count || (now._max.updatedAt?.getTime() ?? 0) !== then.newest) p = await good();
      for (let i = 0; i < p.fresh.length; i += 1000) {
        const rows = p.fresh.slice(i, i + 1000).map((r) => ({ id: randomUUID(), ...r.product }));
        await tx.product.createMany({
          data: rows.map(({ units: _, ...boxes }) => ({ ...boxes, searchText: searchTextOf(boxes) })),
        });
        await tx.productUnit.createMany({
          data: rows.flatMap((r) => r.units.map(({ id: _, ...u }) => ({ ...u, productId: r.id }))),
        });
        await tx.priceChange.createMany({
          data: rows.flatMap((r) =>
            r.units
              .filter((u) => u.price)
              .map((u) => ({
                productId: r.id,
                unitName: u.name,
                newPrice: u.price,
                userId: user.id,
                userName: user.name,
              })),
          ),
        });
        await breathe();
      }
      const easy = p.change.filter((c) => sameUnits(c.next, asInput(c.old)));
      const done = new Set(easy);
      for (let i = 0; i < easy.length; i += 1000) {
        await changeMany(tx, user, easy.slice(i, i + 1000));
        await breathe();
      }
      for (const c of p.change) if (!done.has(c)) await writeProduct(tx, user, c.old, c.next);
    },
    { timeout: 180_000, maxWait: 20_000 },
  );
  const saved = { fresh: p.fresh.length, change: p.change.length };
  await logActivity({
    user,
    action: "product.import",
    entity: "product",
    summary: `Excel import: ${many(saved.fresh, "new product")}, ${saved.change} changed`,
    after: { newProducts: saved.fresh, changedProducts: saved.change, linesWithMistakes: p.problems.length },
  });
  return saved;
}
