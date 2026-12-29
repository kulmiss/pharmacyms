// What the counter sends to the server. No database here: the counter uses these types too.
import { z } from "zod";
import { MAX_MONEY } from "@/lib/limits";
import { MAX_QTY } from "@/modules/stock/rules";

const money = z.number().min(0).max(MAX_MONEY);
const id = z.string().regex(/^[\w-]{8,60}$/, "Bad request.");
const time = z.iso.datetime();
/** Who did it. The token shows that this person logged in on this computer. */
const worker = z.object({
  id: z.string().min(1).max(60),
  token: z.string().max(200),
  /** Started without internet with a PIN that the computer cannot check: the PIN, locked for the server. */
  sealed: z.string().max(1000).optional(),
});

export const PayInput = z.object({
  kind: z.enum(["CASH", "MOBILE", "BANK"]),
  placeId: z.string().max(60).default(""),
  name: z.string().max(60).default(""),
  amount: money,
  /** Cash: what the customer gave. */
  given: money.default(0),
  number: z.string().trim().max(60).default(""),
});

export const SaleLineInput = z.object({
  productId: z.string().max(60),
  unitSize: z.number().int().min(1),
  qty: z.number().int().min(1).max(MAX_QTY),
  price: money,
  taxPercent: z.number().min(0).max(100),
  /** The names on that day, for a sale that comes late. */
  name: z.string().max(250),
  unitName: z.string().max(60),
  /** The batch that the worker picked. Empty = the system takes what expires first. */
  batchId: z.string().max(60).nullish(),
  /** The worker saw the red warning "expired" and went on. */
  expiredOk: z.boolean().default(false),
});

export const SaleInput = z.object({
  id,
  number: z.string().regex(/^[A-Z]{1,3}-\d{6,9}$/),
  shiftId: id,
  at: time,
  worker,
  /** Sold without internet (or the server did not answer): the customer has the products, so it is always kept. */
  offline: z.boolean().default(false),
  lines: z.array(SaleLineInput).min(1, "There are no products in this sale.").max(300, "300 lines at most."),
  discount: money.default(0),
  /** A manager said yes to a discount over the limit. token = the server checked the PIN. */
  approval: z
    .object({
      id: z.string().max(60),
      token: z.string().max(200),
      /** No internet: the PIN, locked. Only the server can open it, and it checks the PIN when the sale arrives. */
      sealed: z.string().max(1000).optional(),
    })
    .nullish(),
  discountWhy: z.string().trim().max(200).default(""),
  tax: z.object({ name: z.string().max(40), inside: z.boolean() }),
  total: money,
  payments: z.array(PayInput).max(10, "10 payments at most."),
});
export type SaleData = z.output<typeof SaleInput>;

export const OpenShiftInput = z.object({ id, at: time, worker, openCash: money });
export const CloseShiftInput = z.object({
  id,
  at: time,
  worker,
  countedCash: money,
  note: z.string().trim().max(300).default(""),
});

export const EventInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("open"), data: OpenShiftInput }),
  z.object({ type: z.literal("sale"), data: SaleInput }),
  z.object({ type: z.literal("close"), data: CloseShiftInput }),
]);
export type SellEvent = z.output<typeof EventInput>;
export type SellEventInput = z.input<typeof EventInput>;

/** What a yes to a discount is for: only this sale, with this sum and this discount. */
export const discountOf = (saleId: string, subtotal: number, discount: number) => `${saleId}|${subtotal}|${discount}`;
/** What the PIN of a worker is for, when the selling page was opened without internet. */
export const startOf = (saleId: string) => `start|${saleId}`;

export const ApproveInput = z.object({
  saleId: id,
  approverId: z.string().min(1).max(60),
  pin: z.string().min(1, "Please type the PIN.").max(8, "The PIN is wrong."),
  subtotal: money,
  discount: money,
});

/** The PIN of a worker: fast at the counter, but not the easiest numbers. null = fine. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4,8}$/.test(pin)) return "The PIN must have 4 to 8 numbers.";
  if (/^(\d)\1+$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin))
    return "This PIN is too easy. Please pick another one.";
  return null;
}

/** A, B, ... Z, AA, AB: the letter of the next computer. */
export function nextLetter(last: string | null): string {
  if (!last) return "A";
  const chars = [...last];
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== "Z") {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join("");
    }
    chars[i] = "A";
  }
  return `A${chars.join("")}`;
}
/** A-000123 */
export const receiptNumber = (letter: string, n: number) => `${letter}-${String(n).padStart(6, "0")}`;

/** Why this sale cannot be cancelled. null = it can. */
export const noCancel = (s: { status: string; returns: number; shiftClosed: boolean }) =>
  s.status !== "DONE"
    ? "This sale is cancelled already."
    : s.returns
      ? "Some products of this sale came back already. Please use Take back for the rest."
      : s.shiftClosed
        ? "The shift of this sale is closed, and its money is counted. Please use Take back."
        : null;
