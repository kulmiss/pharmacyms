// Words and rules of buying. No database here.
import { z } from "zod";
import { MAX_MONEY } from "@/lib/limits";
import { dueDay, wholeNumber } from "@/modules/stock/rules";

export const ORDER_STATUS: Record<string, { label: string; color: "blue" | "amber" | "green" | "gray" }> = {
  ORDERED: { label: "Ordered", color: "blue" },
  PART: { label: "A part is here", color: "amber" },
  DONE: { label: "Everything is here", color: "green" },
  CLOSED: { label: "Closed, not everything came", color: "gray" },
  CANCELLED: { label: "Stopped", color: "gray" },
};

const text = (max: number, what: string) =>
  z.string().trim().max(max, `${what} is too long (${max} letters max).`).default("");
export const SupplierInput = z.object({
  name: z
    .string({ message: "Please type the name of the supplier." })
    .trim()
    .min(2, "Please type the name of the supplier.")
    .max(80, "The name is too long (80 letters max)."),
  phone: text(40, "The phone"),
  email: z
    .string()
    .trim()
    .max(120, "The email is too long.")
    .refine((e) => !e || z.email().safeParse(e).success, "This email address is not right.")
    .default(""),
  address: text(200, "The address"),
  taxNumber: text(40, "The tax number"),
  note: text(500, "The note"),
});
/** A change of a supplier: what is not sent stays as it is. Else an old open window puts back what a coworker changed. */
export const SupplierChange = z.object({
  name: SupplierInput.shape.name.optional(),
  phone: SupplierInput.shape.phone.unwrap().optional(),
  email: SupplierInput.shape.email.unwrap().optional(),
  address: SupplierInput.shape.address.unwrap().optional(),
  taxNumber: SupplierInput.shape.taxNumber.unwrap().optional(),
  note: SupplierInput.shape.note.unwrap().optional(),
});

const price = z
  .number({ message: "Please type the buying price as a number." })
  .min(0, "The buying price cannot be less than 0.")
  .max(MAX_MONEY, "The buying price is too big.");
const amount = z
  .number({ message: "Please type how much." })
  .positive("Please type how much.")
  .max(MAX_MONEY, "This is too much money.");

export const MAX_ORDER_LINES = 1000;
export const OrderInput = z.object({
  branchId: z.string().nullish(),
  supplierId: z.string({ message: "Please pick a supplier." }).min(1, "Please pick a supplier."),
  note: text(500, "The note"),
  lines: z
    .array(
      z.object({
        productId: z.string(),
        unitSize: z.number().int().min(1),
        qty: wholeNumber("The number"),
        cost: price.nullable().default(null),
      }),
    )
    .min(1, "Please add at least one product.")
    .max(MAX_ORDER_LINES, "1,000 lines at most."),
  /** A change: one line of the order that was on the screen. Each save makes new lines, so an old one is gone. */
  seen: z.string().optional(),
});

export const PAY_KINDS = { CASH: "Cash", MOBILE: "Mobile money", BANK: "Bank" } as const;
export type PayKind = keyof typeof PAY_KINDS;

export const PaymentInput = z.object({
  deliveryId: z.string().nullish(),
  amount,
  kind: z.enum(["CASH", "MOBILE", "BANK"], "Please pick how you paid."),
  placeId: z.string().default(""),
  number: text(60, "The payment number"),
  note: text(300, "The note"),
  /** Cash from the cash box of this shift. Empty = other money (the safe, the owner). */
  shiftId: z.string().nullish(),
  /** The worker said yes to paying more than we owe. */
  more: z.boolean().default(false),
});

export const OldBillInput = z.object({
  branchId: z.string().nullish(),
  billNo: text(60, "The bill number"),
  total: amount,
  dueDate: dueDay.default(null),
  note: text(300, "The note"),
});

export const RETURN_REASONS = ["Expired or expires soon", "Broken", "Wrong product", "Too many", "Other"] as const;
export const SupplierReturnInput = z.object({
  branchId: z.string().nullish(),
  supplierId: z.string({ message: "Please pick a supplier." }).min(1, "Please pick a supplier."),
  deliveryId: z.string().nullish(),
  reason: z.enum(RETURN_REASONS, "Please pick a reason."),
  note: text(300, "The note"),
  items: z
    .array(z.object({ batchId: z.string(), qty: wholeNumber("The number") }))
    .min(1, "Please add at least one product.")
    .max(500, "500 lines at most."),
  /** What the supplier gives back. null = the buying prices together. */
  total: z
    .number()
    .min(0, "This cannot be less than 0.")
    .max(MAX_MONEY, "This is too much money.")
    .nullable()
    .default(null),
});

/** Correct the bill of a delivery: number, last day, supplier and the buying prices. */
/** What is not sent stays as it is. */
export const BillInput = z.object({
  supplierId: z.string().nullish(),
  billNo: text(60, "The bill number").unwrap().optional(),
  dueDate: dueDay.optional(),
  lines: z.array(z.object({ id: z.string(), cost: price })).max(5000),
});
