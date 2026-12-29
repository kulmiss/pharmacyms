// The money of one sale. Plain rules with no database: the counter (also without internet) and the server count the same.
import { roundTo } from "./money";
import { taxOfLine } from "./tax";

export type SaleLineIn = {
  /** The price of one unit. */
  price: number;
  /** How many of this unit. */
  qty: number;
  /** 0 = no tax. */
  taxPercent: number;
};
export type SaleLineMoney = { gross: number; discount: number; tax: number; total: number };
export type SaleMoney = {
  lines: SaleLineMoney[];
  /** All lines before the discount. */
  subtotal: number;
  discount: number;
  tax: number;
  /** What the customer pays. */
  total: number;
};

/**
 * discount = money off the whole sale. Each line gets its part, so tax and returns are right for every line.
 * inside = the prices have the tax in them already.
 */
export function saleMoney(lines: SaleLineIn[], discount: number, inside: boolean, decimals: number): SaleMoney {
  const gross = lines.map((l) => roundTo(l.price * l.qty, decimals));
  const subtotal = roundTo(
    gross.reduce((n, g) => n + g, 0),
    decimals,
  );
  const off = Math.min(Math.max(0, roundTo(discount, decimals)), subtotal);
  const parts = shareMoney(off, gross, decimals);
  const out = lines.map((l, i) => {
    const t = taxOfLine(gross[i] - parts[i], l.taxPercent, inside, decimals);
    return { gross: gross[i], discount: parts[i], tax: t.tax, total: t.total };
  });
  const sum = (k: "tax" | "total") =>
    roundTo(
      out.reduce((n, l) => n + l[k], 0),
      decimals,
    );
  return { lines: out, subtotal, discount: off, tax: sum("tax"), total: sum("total") };
}

/**
 * Splits money over the lines, by how big each line is. The parts together are always exactly the money: each line
 * gets its part of what is left, so small rounding never gets lost.
 */
export function shareMoney(money: number, sizes: number[], decimals: number) {
  let leftMoney = money;
  let leftSize = sizes.reduce((n, s) => n + s, 0);
  return sizes.map((s) => {
    const part = leftSize > 0 ? Math.min(s, roundTo((leftMoney * s) / leftSize, decimals)) : 0;
    leftMoney = roundTo(leftMoney - part, decimals);
    leftSize = roundTo(leftSize - s, decimals);
    return part;
  });
}

/** 10% of 26.80 = 2.68 */
export const percentOff = (subtotal: number, percent: number, decimals: number) =>
  roundTo((subtotal * percent) / 100, decimals);

/** Is this discount inside the limit of the worker? One smallest coin more is fine: that is only rounding. */
export const inLimit = (subtotal: number, discount: number, maxPercent: number, decimals: number) =>
  discount <= 0 || discount <= roundTo((subtotal * maxPercent) / 100, decimals) + 1e-9;

/**
 * A customer brings a part of a line back: the money (or tax, or cost) of that part. before = what came back earlier.
 * All parts together are always exactly the whole.
 */
export const partOf = (whole: number, base: number, before: number, now: number, decimals: number) =>
  roundTo(roundTo((whole * (before + now)) / base, decimals) - roundTo((whole * before) / base, decimals), decimals);

export type Paid = { kind: string; placeId: string; name: string; amount: number };
/**
 * How the money goes back: the same way as it came, in the same order. back = what went back earlier.
 * cash = everything in cash.
 */
export function moneyBack(paid: Paid[], back: Paid[], total: number, cash: boolean, decimals: number): Paid[] {
  if (cash || !paid.length) return total > 0 ? [{ kind: "CASH", placeId: "", name: "Cash", amount: total }] : [];
  const used = new Map<string, number>();
  const key = (p: Paid) => `${p.kind}|${p.placeId}`;
  for (const b of back) used.set(key(b), (used.get(key(b)) ?? 0) + b.amount);
  const out = new Map<string, Paid>();
  let left = total;
  for (const p of paid) {
    const gone = Math.min(used.get(key(p)) ?? 0, p.amount);
    used.set(key(p), (used.get(key(p)) ?? 0) - gone);
    const n = roundTo(Math.min(left, p.amount - gone), decimals);
    if (n <= 0) continue;
    const same = out.get(key(p));
    out.set(key(p), { ...p, amount: roundTo((same?.amount ?? 0) + n, decimals) });
    left = roundTo(left - n, decimals);
  }
  // Earlier money went back in cash, so not everything fits the old way: the rest is cash.
  if (left > 0) {
    const same = out.get("CASH|");
    out.set("CASH|", {
      kind: "CASH",
      placeId: "",
      name: "Cash",
      amount: roundTo((same?.amount ?? 0) + left, decimals),
    });
  }
  return [...out.values()].map(({ kind, placeId, name, amount }) => ({ kind, placeId, name, amount }));
}
