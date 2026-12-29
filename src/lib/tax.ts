// Tax. Plain rules with no database, so the counter (also without internet) and the server count the same.
import { roundTo } from "./money";

/**
 * The tax of one line. amount = price x number, after the discount.
 * inside = the amount has the tax in it already (100 with 15% inside: 13.04 is tax, the customer pays 100).
 * Else the tax comes on top (100 with 15%: 15 is tax, the customer pays 115).
 */
export function taxOfLine(amount: number, percent: number, inside: boolean, decimals: number) {
  const base = roundTo(amount, decimals);
  if (!(percent > 0)) return { net: base, tax: 0, total: base };
  if (inside) {
    const tax = roundTo((base * percent) / (100 + percent), decimals);
    return { net: roundTo(base - tax, decimals), tax, total: base };
  }
  const tax = roundTo((base * percent) / 100, decimals);
  return { net: base, tax, total: roundTo(base + tax, decimals) };
}

/** The percent of a product: its own, or the normal one. Tax off = 0 for everything. */
export const taxPercentFor = (tax: { on: boolean; percent: number }, own: number | null | undefined) =>
  tax.on ? (own ?? tax.percent) : 0;
