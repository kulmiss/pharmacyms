// Money. One pharmacy uses one kind of money (Settings > Country and money).
import { latinDigits } from "./digits";

export function toNum(v: unknown): number {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  return Number(String(v));
}

/**
 * Reads a number a person typed. "1,000" and "1,000.50" are thousands, "12,5" is 12.5.
 * Empty = null. Not a clear number = NaN (then show BAD_NUMBER, never save it as 0 or empty).
 * "1.000" is a thousand in many countries, and 1 in others. So it is not clear, except for money that has 3 numbers
 * after the dot (decimals = 3). There "1,500" is not clear: 1500 in Kuwait, and one and a half in Tunisia.
 * "1,00,000" is a hundred thousand in India and Pakistan.
 */
export function typedNumber(v: unknown, decimals = 2): number | null {
  const s = latinDigits(String(v ?? "")).replace(/\s/g, "");
  if (!s) return null;
  if (decimals >= 3 && /^-?[1-9]\d{0,2},\d{3}$/.test(s)) return NaN;
  if (/^-?[1-9]\d?(,\d\d)+,\d{3}(\.\d*)?$/.test(s)) return Number(s.replace(/,/g, ""));
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)) return Number(s.replace(/,/g, ""));
  if (decimals < 3 && /^-?[1-9]\d{0,2}\.\d\d0$/.test(s)) return NaN;
  if (/^-?\d*[.,]?\d+$|^-?\d+[.,]$/.test(s)) return Number(s.replace(",", "."));
  return NaN;
}
export const BAD_NUMBER = "Please type a clear number, like 1000 or 12.5.";

/** The money of the pharmacy, from Settings: "KES" with 2 numbers after the dot, "UGX" with 0, "KWD" with 3. */
export type Money = { currency: string; decimals: number };

/** How many numbers after the dot this kind of money normally has. */
export function currencyDecimals(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Round, half up (also for minus numbers: away from 0). The text way has no float errors: 1.005 becomes 1.01. */
export function roundTo(n: number, decimals: number) {
  if (!Number.isFinite(n)) return n;
  // 12 good numbers are enough for all money, and they take away errors like 83.32499999999999 for 83.325.
  const clean = Number(Math.abs(n).toPrecision(14));
  const [a, e = "0"] = String(clean).split("e");
  const up = Math.round(Number(`${a}e${Number(e) + decimals}`));
  const [b, f = "0"] = String(up).split("e");
  return Math.sign(n) * Number(`${b}e${Number(f) - decimals}`) + 0; // "+ 0" makes 0 from -0
}
export const round2 = (n: number) => roundTo(n, 2);

/** "1,250.50 KES". Whole numbers have no dot: "1,250 KES". */
export function formatMoney(amount: unknown, money: Money) {
  return `${formatAmount(amount, money.decimals)}${money.currency ? ` ${money.currency}` : ""}`;
}

// Speed: each format is made one time, not again for each number on the screen.
const formats = new Map<string, Intl.NumberFormat>();
/** The number without the kind of money. */
export function formatAmount(amount: unknown, decimals: number) {
  const n = roundTo(toNum(amount), decimals);
  const min = n % 1 ? decimals : 0;
  const key = `${min}|${decimals}`;
  let f = formats.get(key);
  if (!f)
    formats.set(
      key,
      (f = new Intl.NumberFormat("en-US", { minimumFractionDigits: min, maximumFractionDigits: decimals })),
    );
  return f.format(n);
}
