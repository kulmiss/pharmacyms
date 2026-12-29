// The rules of a product. No database here: the screen, the Excel import and the server use the same ones.
import { z } from "zod";
import { MAX_MONEY } from "@/lib/limits";
import { roundTo } from "@/lib/money";
import { unitsProblem } from "@/lib/units";

export const KINDS = {
  MEDICINE: "Medicine",
  COSMETIC: "Skin and hair care",
  BABY: "Mother and baby",
  TOOL: "Medical tool",
  OTHER: "Other",
} as const;
export type Kind = keyof typeof KINDS;
export const KIND_KEYS = Object.keys(KINDS) as [Kind, ...Kind[]];

/** Ideas for the boxes. The pharmacy can type any other word. */
export const FORMS = [
  "Tablet",
  "Capsule",
  "Syrup",
  "Drops",
  "Injection",
  "Cream",
  "Ointment",
  "Gel",
  "Inhaler",
  "Powder",
  "Spray",
  "Suppository",
];
/** Like carton, box, strip, pill. The Excel file has a place for so many. */
export const MAX_UNITS = 4;
export const UNIT_NAMES = ["box", "strip", "pill", "capsule", "bottle", "tube", "pack", "sachet", "ampoule", "piece"];

const text = (what: string, max = 100) =>
  z.string().trim().max(max, `${what} is too long (${max} letters max).`).default("");

export const UnitFields = z.object({
  id: z.string().optional(),
  name: z.string().trim().max(30, "The name of a unit is too long (30 letters max)."),
  size: z.number({ message: "Please type how many are in the unit." }),
  price: z
    .number({ message: "Please type the price as a number." })
    .min(0, "The price cannot be less than 0.")
    .max(MAX_MONEY, "The price is too big."),
  sell: z.boolean().default(true),
  barcode: z
    .string()
    .trim()
    .max(60, "The barcode is too long.")
    .nullish()
    .transform((b) => b || null),
});
export type UnitInput = z.output<typeof UnitFields>;

/** The boxes of a product, without its units. */
export const ProductBoxes = z.object({
  kind: z.enum(KIND_KEYS).default("MEDICINE"),
  name: z.string().trim().min(2, "Please type the name of the product.").max(150, "The name is too long."),
  generic: text("The general medicine name", 150),
  brand: text("The brand"),
  strength: text("The strength", 60),
  form: text("The form", 60),
  groupName: text("The group", 60),
  maker: text("The maker"),
  shelf: text("The shelf place", 40),
  needsPaper: z.boolean().default(false),
  taxPercent: z
    .number({ message: "Please type the tax percent as a number." })
    .min(0, "The tax percent must be 0 or more.")
    .max(100, "The tax percent must be 100 or less.")
    .nullable()
    .default(null),
  lowStock: z
    .number({ message: "Please type the lowest stock as a number." })
    .int("The lowest stock must be a whole number.")
    .min(0, "The lowest stock cannot be less than 0.")
    .max(1_000_000_000, "The lowest stock is too big.")
    .default(0),
});

export const ProductFields = ProductBoxes.extend({
  photoUrl: z.string().max(500).default(""),
  units: z
    .array(UnitFields)
    .min(1, "A product needs at least one unit, like pill or piece.")
    .max(MAX_UNITS, `${MAX_UNITS} units at most.`),
}).superRefine((p, ctx) => {
  const wrong = unitsProblem(p.units);
  if (wrong) ctx.addIssue({ code: "custom", path: ["units"], message: wrong });
  const codes = p.units.flatMap((u) => (u.barcode ? [u.barcode] : []));
  if (new Set(codes).size < codes.length)
    ctx.addIssue({ code: "custom", path: ["units"], message: "Two units have the same barcode." });
  if (p.units.length && !p.units.some((u) => u.sell))
    ctx.addIssue({ code: "custom", path: ["units"], message: "Customers must be able to buy at least one unit." });
});
export type ProductInput = z.output<typeof ProductFields>;

/** "The price of a pill can have 2 numbers after the dot." or null. */
export function priceProblem(units: { name: string; price: number }[], decimals: number) {
  const u = units.find((x) => roundTo(x.price, decimals) !== x.price);
  if (!u) return null;
  return decimals
    ? `The price of "${u.name}" can have ${decimals} numbers after the dot, not more.`
    : `The price of "${u.name}" must be a whole number.`;
}

/** Small letters, no accents, one space: "Crème  500 MG" -> "creme 500 mg". */
export const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

type Names = { name: string; generic: string; brand: string; strength: string; form: string };
/** All names in one line, for the search. "500 mg" is there as "500mg" too. */
export function searchTextOf(p: Names) {
  const all = plain([p.name, p.generic, p.brand, p.strength, p.form].filter(Boolean).join(" "));
  const glued = plain(p.strength).replace(/\s/g, "");
  return glued && !all.includes(glued) ? `${all} ${glued}` : all;
}

/** "Panadol 500 mg": the name a worker sees in every list. The strength is not written two times. */
export function fullName(p: { name: string; strength: string }) {
  const has = plain(p.name).replace(/\s/g, "").includes(plain(p.strength).replace(/\s/g, ""));
  return p.strength && !has ? `${p.name} ${p.strength}` : p.name;
}

/** Two products are the same when name, strength, form and maker are the same. */
export const sameKey = (p: { name: string; strength: string; form: string; maker: string }) =>
  [p.name, p.strength.replace(/\s/g, ""), p.form, p.maker].map(plain).join("|");
