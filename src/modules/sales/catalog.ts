// What a computer at the counter keeps: the products of its branch, so searching is fast and works without internet.
// Never the buying prices.
import type { Register } from "@prisma/client";
import { can, type CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getFeatures } from "@/lib/features";
import { getSettings, moneyOf } from "@/lib/settings";
import { fullName } from "@/modules/products/rules";
import { dayOf } from "@/modules/stock/rules";
import { approversOf } from "./approvals";
import { lockKey, pinMark } from "./box";
import { workerToken } from "./registers";
import type { CounterProduct } from "./counter-types";

const LOOK_BACK_MS = 60_000;

/**
 * From when must the next question of a counter ask? Changes get their time before they are ready. So we look back a
 * bit, and never later than the start of the oldest work that is still being saved. Before, a very long Excel import
 * could finish later than that, and some counters never got the new prices.
 */
export async function nextSince(lookBack = LOOK_BACK_MS) {
  const [busy] = await db.$queryRaw<{ ms: number | null }[]>`
    SELECT (extract(epoch FROM clock_timestamp() - min(xact_start)) * 1000)::float AS ms FROM pg_stat_activity
    WHERE datname = current_database() AND backend_xid IS NOT NULL`;
  return new Date(Date.now() - lookBack - (busy?.ms ?? 0));
}

/** since = only what changed after that moment. gone = products that are turned off now. */
export async function catalog(branchId: string, since: Date | null) {
  const next = await nextSince(); // before reading: what is ready later comes with the next question
  let ids: string[] | null = null;
  if (since) {
    const [products, batches] = await Promise.all([
      db.product.findMany({ where: { updatedAt: { gte: since } }, select: { id: true } }),
      db.batch.findMany({
        where: { branchId, updatedAt: { gte: since } },
        select: { productId: true },
        distinct: ["productId"],
      }),
    ]);
    ids = [...new Set([...products.map((p) => p.id), ...batches.map((b) => b.productId)])];
    // After a big import it is lighter to send everything again.
    if (ids.length > 5000) ids = null;
  }
  const list = await counterProducts(branchId, ids);
  const here = new Set(list.map((p) => p.id));
  return { all: !ids, products: list, gone: (ids ?? []).filter((id) => !here.has(id)), next: next.toISOString() };
}

export async function counterProducts(branchId: string, ids: string[] | null): Promise<CounterProduct[]> {
  if (ids && !ids.length) return [];
  const only = ids ? { in: ids } : undefined;
  const [products, batches] = await Promise.all([
    db.product.findMany({
      where: { active: true, id: only },
      include: { units: { orderBy: { size: "desc" } }, places: { where: { branchId } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    db.batch.findMany({
      where: { branchId, qty: { not: 0 }, productId: only },
      select: { id: true, productId: true, batchNo: true, expiry: true, qty: true },
    }),
  ]);
  const byProduct = Map.groupBy(batches, (b) => b.productId);
  return products.map((p) => ({
    id: p.id,
    name: fullName(p),
    generic: p.generic,
    brand: p.brand,
    form: p.form,
    group: p.groupName,
    shelf: p.places[0]?.shelf ?? p.shelf,
    paper: p.needsPaper,
    tax: p.taxPercent === null ? null : Number(p.taxPercent),
    units: p.units.map((u) => ({
      name: u.name,
      size: u.size,
      price: Number(u.price),
      sell: u.sell,
      barcode: u.barcode,
    })),
    text: p.searchText,
    batches: (byProduct.get(p.id) ?? []).map((b) => ({ id: b.id, no: b.batchNo, expiry: dayOf(b.expiry), qty: b.qty })),
  }));
}

/** Everything else the selling page needs to start: who, which shift, and the settings. */
export async function counterStart(reg: Register, user: CurrentUser) {
  const [s, features, shift, branch, approvers, pin, people] = await Promise.all([
    getSettings(),
    getFeatures(),
    db.shift.findFirst({ where: { registerId: reg.id, closedAt: null } }),
    db.branch.findUniqueOrThrow({ where: { id: reg.branchId } }),
    approversOf(reg.branchId),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { pinHash: true, pinCheck: true } }),
    db.user.findMany({ where: { active: true }, select: { id: true, pinCheck: true } }),
  ]);
  return {
    now: new Date().toISOString(),
    register: { id: reg.id, letter: reg.letter, name: reg.name, active: reg.active, lastNumber: reg.lastNumber },
    branch: { id: branch.id, name: branch.name, address: branch.address, phone: branch.phone },
    /** false = the owner closed this branch: nobody sells here. */
    branchOpen: branch.active,
    /** A worker of another branch can not sell here. */
    rightBranch: user.allBranches || user.branchId === reg.branchId,
    worker: {
      id: user.id,
      name: user.name,
      maxDiscount: user.maxDiscount,
      token: workerToken(user.id, reg.id),
      sell: can(user, "sales.sell"),
      shifts: can(user, "shifts.do"),
      phone: user.phone,
      role: user.roleName,
      hasPin: !!pin.pinHash,
      /**
       * To check the PIN without internet. Not for people who can say yes to discounts: somebody with time and this
       * computer could find a short PIN from it.
       */
      pinCheck: can(user, "approvals.give") ? null : pin.pinCheck,
    },
    shift: shift && {
      id: shift.id,
      userId: shift.userId,
      userName: shift.userName,
      openedAt: shift.openedAt.toISOString(),
      openCash: Number(shift.openCash),
    },
    approvers,
    /**
     * Who still works here, and a mark that is another one after a new PIN. So this computer forgets people who left,
     * and old PINs.
     */
    people: people.map((p) => ({ id: p.id, mark: pinMark(p.pinCheck) })),
    settings: {
      money: moneyOf(s),
      timeZone: s.pharmacy.timeZone,
      calendar: s.calendar,
      tax: s.tax,
      receipt: s.receipt,
      name: s.branding.name,
      logoUrl: s.branding.logoUrl,
      color: s.branding.brandColor,
      shortcuts: features.shortcuts,
      idle: s.idleLogoutMinutes,
      /** With this key the computer locks things that only the server can open. */
      lock: lockKey(),
      places: {
        mobile: s.payments.mobile.filter((p) => p.on).map(({ id, name }) => ({ id, name })),
        bank: s.payments.bank.filter((p) => p.on).map(({ id, name }) => ({ id, name })),
      },
      scanner: s.scanner,
      blockExpired: s.blockExpired,
      expiryDays: s.expiryDays,
      offlineDays: s.offlineDays,
      offline: features.offline,
      hold: features.hold,
      discounts: features.discounts,
    },
  };
}
