// Batches and expiry dates. Plain rules with no database, so the counter and the server do the same.
import { formatDayKey, moveDay, type Calendar } from "./dates";
import { latinDigits } from "./digits";

/** A day like "2027-03-31". The expiry day is the LAST good day. null = this product does not expire. */
export type Day = string;
export type BatchInfo = { id: string; expiry: Day | null; qty: number };

export const isExpired = (expiry: Day | null, today: Day) => !!expiry && expiry < today;

/** Days until the product cannot be sold any more. Today is the last day = 0. Expired = below 0. */
export function daysLeft(expiry: Day, today: Day) {
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
}

/** The order to sell: first what expires first. Without a date comes after that. Expired is last. */
export function sellOrder<T extends BatchInfo>(batches: T[], today: Day): T[] {
  const group = (b: T) => (isExpired(b.expiry, today) ? 2 : b.expiry ? 0 : 1);
  return [...batches].sort(
    (a, b) => group(a) - group(b) || (a.expiry ?? "").localeCompare(b.expiry ?? "") || a.id.localeCompare(b.id),
  );
}

/**
 * Takes a number (smallest units) from the batches in the right order. first = the batch the worker picked.
 * missing = how many are not in stock.
 */
export function takeFrom<T extends BatchInfo>(batches: T[], qty: number, today: Day, first?: string | null) {
  let list = sellOrder(batches, today).filter((b) => b.qty > 0);
  if (first) list = [...list.filter((b) => b.id === first), ...list.filter((b) => b.id !== first)];
  const parts: { batch: T; qty: number }[] = [];
  let missing = qty;
  for (const batch of list) {
    if (missing <= 0) break;
    const n = Math.min(batch.qty, missing);
    parts.push({ batch, qty: n });
    missing -= n;
  }
  return { parts, missing };
}

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const key = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Reads the expiry date from a box. "03/2027", "3/27" and "2027-03" mean the last day of March 2027.
 * A full day works too, in the date style of the pharmacy: "24/12/2027". Empty = null. Not clear = "wrong".
 */
export function readExpiry(text: string, calendar?: Calendar): Day | null | "wrong" {
  const t = latinDigits(text)
    .trim()
    .replace(/[\s.\-\\]+/g, "/");
  if (!t) return null;
  const n = t.split("/").map((x) => (/^\d+$/.test(x) ? Number(x) : NaN));
  if (n.some(Number.isNaN)) return "wrong";
  const year = (y: number) => (y < 100 ? 2000 + y : y);
  let y: number, m: number, d: number | null;
  if (n.length === 1 && /^\d{4}$/.test(t))
    [m, y, d] = [Math.floor(n[0] / 100), year(n[0] % 100), null]; // "0327"
  else if (n.length === 2) [y, m, d] = n[0] > 1000 ? [n[0], n[1], null] : [year(n[1]), n[0], null];
  else if (n.length === 3) {
    if (n[0] > 1000) [y, m, d] = [n[0], n[1], n[2]];
    else if (calendar === "mdy") [m, d, y] = [n[0], n[1], year(n[2])];
    else [d, m, y] = [n[0], n[1], year(n[2])];
  } else return "wrong";
  if (m < 1 || m > 12 || y < 2000 || y > 2099) return "wrong";
  if (d === null) return key(y, m, lastDay(y, m));
  return d >= 1 && d <= lastDay(y, m) ? key(y, m, d) : "wrong";
}

export type ExpiryState = "expired" | "soon" | "ok" | "none";
/** days = the lists from Settings (30, 60, 90). "soon" = inside the longest one. */
export function expiryState(expiry: Day | null, today: Day, days: number[]): ExpiryState {
  if (!expiry) return "none";
  if (isExpired(expiry, today)) return "expired";
  return expiry <= moveDay(today, Math.max(0, ...days)) ? "soon" : "ok";
}

/** "Expired 31 Mar 2026", "Today is the last day", "31 Mar 2027 (12 days left)". */
export function expiryText(expiry: Day | null, today: Day, calendar?: Calendar) {
  if (!expiry) return "No expiry date";
  const day = formatDayKey(expiry, calendar);
  const left = daysLeft(expiry, today);
  if (left < 0) return `Expired ${day}`;
  if (left === 0) return `${day} (today is the last day)`;
  return left <= 90 ? `${day} (${left} ${left === 1 ? "day" : "days"} left)` : day;
}
