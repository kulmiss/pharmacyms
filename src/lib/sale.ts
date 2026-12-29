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
