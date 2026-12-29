// Words and rules of the stock. No database here.
import { z } from "zod";

/** Why the stock changed. The key is saved, people see the words. */
export const MOVE_KINDS = {
  START: "First stock",
  RECEIVE: "Delivery",
  SALE: "Sale",
  CANCEL: "Cancelled sale",
  RETURN: "Customer return",
  REMOVE: "Taken out",
  COUNT: "Stock count",
  SEND: "Sent to a branch",
  ARRIVE: "Came from a branch",
  SUPPLIER: "Back to supplier",
} as const;
export type MoveKind = keyof typeof MOVE_KINDS;

export const REMOVE_REASONS = ["Expired", "Broken", "Lost", "Used in the pharmacy", "Other"] as const;

export const expiryDay = z
  .string()
  .regex(/^20\d\d-\d\d-\d\d$/, "Please type the expiry date like 03/2027.")
  .refine(
    (d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d,
    "This expiry date does not exist.",
  )
  .nullable();
/** The last day to pay a bill. */
export const dueDay = z
  .string()
  .regex(/^20\d\d-\d\d-\d\d$/, "Please pick the last day to pay.")
  .refine(
    (d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d,
    "This day does not exist.",
  )
  .nullable();
export const batchNumber = z.string().trim().max(60, "The batch number is too long (60 letters max).").default("");

/** How many smallest units can move in one line. */
export const MAX_QTY = 100_000_000;
export const wholeNumber = (what: string) =>
  z
    .number({ message: `${what} must be a number.` })
    .int(`${what} must be a whole number.`)
    .min(1, `${what} must be 1 or more.`)
    .max(MAX_QTY, `${what} is too big.`);

/** A Date from the database (only a day) -> "2027-03-31". */
export const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (day: string | null | undefined) => (day ? new Date(`${day}T00:00:00Z`) : null);

export const COUNT_STATUS: Record<string, { label: string; color: "blue" | "amber" | "green" | "gray" }> = {
  OPEN: { label: "Counting now", color: "blue" },
  WAITING: { label: "Waits for a manager", color: "amber" },
  DONE: { label: "Done", color: "green" },
  CANCELLED: { label: "Stopped", color: "gray" },
};

export const TRANSFER_STATUS: Record<string, { label: string; color: "blue" | "amber" | "green" | "gray" }> = {
  SENT: { label: "On the way", color: "amber" },
  RECEIVED: { label: "Received", color: "green" },
  CANCELLED: { label: "Stopped", color: "gray" },
};
