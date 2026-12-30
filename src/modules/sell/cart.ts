// The open sale on the screen. Plain rules with no database and no page.
import { isExpired, takeFrom, type BatchInfo } from "@/lib/batches";
import { percentOff, saleMoney, inLimit, type SaleMoney } from "@/lib/sale";
import { taxPercentFor } from "@/lib/tax";
import { typedNumber } from "@/lib/money";
import type { CounterProduct, CounterUnit } from "@/modules/sales/counter-types";

export type CartLine = {
  key: string;
  productId: string;
  size: number;
  qty: number;
  /** The batch that the worker picked. */
  batchId?: string;
  /** The worker saw the red warning and goes on. */
  expiredOk?: boolean;
};
export type Approval = {
  id: string;
  name: string;
  token: string;
  /** No internet: the locked PIN, in place of the token. */
  sealed?: string;
  subtotal: number;
  discount: number;
};
export type Cart = {
  /** Made here: the same sale sent two times is saved one time. */
  id: string;
  lines: CartLine[];
  off: { kind: "percent" | "money"; text: string; why: string };
  approval?: Approval;
};
export type Rules = {
  tax: { on: boolean; percent: number; inside: boolean };
  decimals: number;
  blockExpired: boolean;
  /** What this worker may give without a manager. */
  maxDiscount: number;
  /** The owner turned discounts off. A discount from before, also of a held sale, does not count any more. */
  noDiscount?: boolean;
};
/** Sold here, but the server does not know it yet: smallest units for each product. */
export type Pending = Map<string, number>;

export const emptyCart = (id: string): Cart => ({ id, lines: [], off: { kind: "percent", text: "", why: "" } });

/** The batches without what waits here, and without what the lines before took. */
export function openBatches(p: CounterProduct, used: number, today: string, taken = new Map<string, number>()) {
  let list: BatchInfo[] = p.batches.map((b) => ({ ...b, qty: b.qty - (taken.get(b.id) ?? 0) }));
  if (used > 0) {
    const { parts } = takeFrom(list, used, today);
    const off = new Map(parts.map((x) => [x.batch.id, x.qty]));
    list = list.map((b) => ({ ...b, qty: b.qty - (off.get(b.id) ?? 0) }));
  }
  return list;
}
export const stockOf = (p: CounterProduct, pending: Pending) =>
  p.batches.reduce((n, b) => n + b.qty, 0) - (pending.get(p.id) ?? 0);

/** The date that goes out next: the earliest one that is still good. All expired: an expired one. */
export function nextExpiry(p: CounterProduct, pending: Pending, today: string): string | null {
  const { parts } = takeFrom(openBatches(p, pending.get(p.id) ?? 0, today), 1, today);
  return parts[0]?.batch.expiry ?? null;
}

export type LineView = {
  line: CartLine;
  product: CounterProduct | null;
  unit: CounterUnit | null;
  price: number;
  taxPercent: number;
  /** Where it comes from. */
  parts: { batch: BatchInfo; qty: number }[];
  /** How many smallest units are not in stock. */
  missing: number;
  /** The date of an expired batch in this line. */
  expired: string | null;
  /** This line cannot be sold: why. */
  stop: "gone" | "price" | "blocked" | "expired" | null;
};
export type CartView = {
  lines: LineView[];
  money: SaleMoney;
  /** The number in the discount box is not clear. */
  badDiscount: boolean;
  needsManager: boolean;
  approved: boolean;
  papers: string[];
};

export function viewCart(
  cart: Cart,
  byId: Map<string, CounterProduct>,
  pending: Pending,
  today: string,
  rules: Rules,
): CartView {
  const taken = new Map<string, number>();
  const lines = cart.lines.map((line): LineView => {
    const product = byId.get(line.productId) ?? null;
    const unit = product?.units.find((u) => u.size === line.size && u.sell) ?? null;
    if (!product || !unit)
      return { line, product, unit, price: 0, taxPercent: 0, parts: [], missing: 0, expired: null, stop: "gone" };
    const free = openBatches(product, pending.get(product.id) ?? 0, today, taken);
    const { parts, missing } = takeFrom(free, line.qty * line.size, today, line.batchId);
    for (const x of parts) taken.set(x.batch.id, (taken.get(x.batch.id) ?? 0) + x.qty);
    const expired = parts.find((x) => isExpired(x.batch.expiry, today))?.batch.expiry ?? null;
    const stop = !unit.price
      ? "price"
      : expired && rules.blockExpired
        ? "blocked"
        : expired && !line.expiredOk
          ? "expired"
          : null;
    return {
      line,
      product,
      unit,
      price: unit.price,
      taxPercent: taxPercentFor(rules.tax, product.tax),
      parts,
      missing,
      expired,
      stop,
    };
  });
  const sums = lines.map((l) => ({ price: l.price, qty: l.line.qty, taxPercent: l.taxPercent }));
  const { subtotal } = saleMoney(sums, 0, rules.tax.inside, rules.decimals);
  const typed = rules.noDiscount ? 0 : (typedNumber(cart.off.text, rules.decimals) ?? 0);
  const badDiscount =
    !Number.isFinite(typed) || typed < 0 || typed > (cart.off.kind === "percent" ? 100 : Math.max(subtotal, 0));
  const discount = badDiscount ? 0 : cart.off.kind === "percent" ? percentOff(subtotal, typed, rules.decimals) : typed;
  const money = saleMoney(sums, discount, rules.tax.inside, rules.decimals);
  const over = !inLimit(money.subtotal, money.discount, rules.maxDiscount, rules.decimals);
  const a = cart.approval;
  const approved = over && !!a && a.subtotal === money.subtotal && a.discount === money.discount;
  return {
    lines,
    money,
    badDiscount,
    needsManager: over && !approved,
    approved,
    papers: [...new Set(lines.filter((l) => l.product?.paper).map((l) => l.product!.name))],
  };
}

/** Puts a product in the sale. The same product and unit again: one more on the same line. */
export function addToCart(cart: Cart, productId: string, size: number, key: string, qty = 1): Cart {
  const same = cart.lines.find((l) => l.productId === productId && l.size === size);
  // The newest line is on top, and it is the one that the keys + and - change.
  if (same) return { ...cart, lines: [{ ...same, qty: same.qty + qty }, ...cart.lines.filter((l) => l !== same)] };
  return { ...cart, lines: [{ key, productId, size, qty }, ...cart.lines] };
}
export const changeLine = (cart: Cart, key: string, patch: Partial<CartLine>): Cart => ({
  ...cart,
  lines: cart.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
});
export const removeLine = (cart: Cart, key: string): Cart => ({
  ...cart,
  lines: cart.lines.filter((l) => l.key !== key),
});

/**
 * The unit for the first tap: the one that was sold last time. Else the smallest unit that is not one single pill
 * (a strip, a bottle), else what there is.
 */
export function firstUnit(p: CounterProduct, last?: number): CounterUnit | null {
  const sell = p.units.filter((u) => u.sell && u.price > 0).sort((a, b) => a.size - b.size);
  return sell.find((u) => u.size === last) ?? sell.find((u) => u.size > 1) ?? sell[0] ?? null;
}

// ---------- Payment ----------
export type PlacePay = {
  key: string;
  kind: "MOBILE" | "BANK";
  placeId: string;
  name: string;
  amount: string;
  number: string;
};
export type PayPlan = {
  /** Mobile money and bank together. */
  placed: number;
  /** What is left for cash. */
  cash: number;
  given: number;
  change: number;
  problem: string | null;
};
/** A product was scanned into a box for the money in the cash box. Nobody has a cash box with 12 numbers. */
export const isCode = (known: { has(code: string): boolean }, text: string) =>
  known.has(text.trim()) || /^\d{12,}$/.test(text.trim());
export const SCANNED = "This is a barcode, not money. Please type how much the customer gives.";
/** Mobile money and bank have their own numbers. Cash always takes the rest, so the sum is always right. */
export function payPlan(total: number, places: PlacePay[], givenText: string, decimals: number): PayPlan {
  const unit = 10 ** decimals;
  const whole = (n: number) => Math.round(n * unit) / unit;
  let problem: string | null = null;
  let placed = 0;
  for (const p of places) {
    const n = typedNumber(p.amount, decimals);
    if (n === null || !Number.isFinite(n) || n <= 0) problem ??= `Please type how much is paid with ${p.name}.`;
    else {
      if (whole(n) !== n) problem ??= `The money of ${p.name} has too many numbers after the dot.`;
      placed = whole(placed + n);
    }
    if (!p.number.trim()) problem ??= `Please type the payment number of ${p.name}.`;
  }
  const cash = whole(total - placed);
  if (cash < 0) problem ??= "This is more than the total.";
  const typed = typedNumber(givenText, decimals);
  const given = cash > 0 ? (typed ?? cash) : 0;
  if (cash > 0 && !Number.isFinite(given)) problem ??= "Please type a clear number for the cash.";
  else if (cash > 0 && given < cash) problem ??= "The cash is not enough.";
  // Somebody scanned a product here. Nobody gives a thousand times too much.
  else if (given >= 10_000_000 && given > cash * 1000) problem ??= SCANNED;
  return { placed, cash: Math.max(0, cash), given, change: cash > 0 ? Math.max(0, whole(given - cash)) : 0, problem };
}

/** Round sums that a customer often gives: 26.80 -> 30, 50, 100. */
export function cashIdeas(amount: number): number[] {
  if (!(amount > 0)) return [];
  const out = new Set<number>();
  const top = 10 ** Math.floor(Math.log10(amount));
  for (const step of [top / 2, top, top * 2, top * 5, top * 10]) {
    const n = Math.ceil(amount / step - 1e-9) * step;
    if (n > amount && Number.isInteger(n)) out.add(n);
  }
  return [...out].sort((a, b) => a - b).slice(0, 4);
}

/**
 * The open sale after a new start. The database knows which sale is open. If the note is about the same sale, it is
 * the newest: a finished or held sale has another id, so it never comes back from the note.
 */
export function newestCart(saved: Cart | undefined, note: string | null): Cart | undefined {
  try {
    const n = JSON.parse(note ?? "null") as Cart | null;
    if (n?.lines && (!saved || saved.id === n.id)) return n;
  } catch {}
  return saved;
}
