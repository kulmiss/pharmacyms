// The Activity Log saves what changed as data for the computer. Here it becomes a short list that people can read.
import { PERMISSION_GROUPS } from "./permissions";
import { settingName } from "./activity-names";
import { PARTS, TEXTS, type PartKey, type TextKey } from "./website";

const NAMES: Record<string, string> = {
  a: "Answer",
  accentColor: "Accent color",
  active: "In use",
  allBranches: "Sees all branches",
  authToken: "Auth Token",
  decimals: "Numbers after the dot",
  generic: "General medicine name",
  groupName: "Group",
  batchNo: "Batch number",
  billNo: "Bill number",
  expiry: "Expiry date",
  hidden: "Hidden parts",
  image: "Picture",
  inside: "Tax is inside the prices",
  kind: "Type",
  lat: "Map place (latitude)",
  lng: "Map place (longitude)",
  lowStock: "Lowest stock",
  mainColor: "Main color",
  maxDiscount: "Biggest discount (percent)",
  mobile: "Mobile money",
  needsPaper: "Needs a doctor's paper",
  new: "New price",
  offReason: "Why it is turned off",
  old: "Old price",
  on: "On",
  order: "Order of the parts",
  own: "Own parts",
  paper: "Paper width (mm)",
  percent: "Percent",
  permissions: "May do",
  phoneCode: "Phone code",
  phoneLength: "Numbers in a phone",
  phoneLengthMax: "Numbers in a phone, at most",
  photoUrl: "Photo",
  q: "Question",
  qty: "Number",
  reviews: "What people say",
  setupDone: "Setup is done",
  taxPercent: "Own tax percent",
  timeZone: "Time zone",
  texts: "Texts",
  topImage: "Big picture at the top",
  aboutImage: "Picture on About us",
};

const WORDS: Record<string, string> = {
  CASH: "Cash",
  MEDICINE: "Medicine",
  COSMETIC: "Skin and hair care",
  BABY: "Mother and baby",
  TOOL: "Medical tool",
  OTHER: "Other",
  MOBILE: "Mobile money",
  BANK: "Bank",
  gregorian: "24 Dec 2026",
  dmy: "24/12/2026",
  mdy: "12/24/2026",
  ymd: "2026-12-24",
  ethiopian: "Ethiopian",
};

const PERMISSIONS = new Map(PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => [p.key, p.label] as const)));

/** Only the computer needs these: long record numbers and save times. */
const HIDDEN = /^(id|key|formKey|stamp|createdAt|updatedAt|sentAt|by|entity)$|[a-z]Ids?$|(Hash|Key)$/;

/** "top.title" -> "Top of the page, Title". */
const websiteText = (key: TextKey) => `${PARTS[key.split(".")[0] as PartKey].name}, ${TEXTS[key].label}`;

/** "openingHours" -> "Opening hours". */
function nameOf(key: string): string {
  if (NAMES[key]) return NAMES[key];
  if (Object.hasOwn(TEXTS, key)) return websiteText(key as TextKey);
  if (settingName(key) !== key) return settingName(key);
  const t = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

type Day = (d: string) => string;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function valueOf(v: unknown, day: Day): string {
  if (v === null || v === undefined || v === "") return "Empty";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) {
    if (!v.length) return "None";
    if (v.some(isObject)) return v.map((x) => valueOf(x, day)).join("\n");
    return v.map((x) => valueOf(x, day)).join(", ");
  }
  if (isObject(v)) {
    const own = Object.entries(v).filter(([k, x]) => !HIDDEN.test(k) && x !== undefined);
    return own.map(([k, x]) => `${nameOf(k)}: ${valueOf(x, day)}`).join(", ") || "Empty";
  }
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(s)) return day(s);
  return PERMISSIONS.get(s) ?? WORDS[s] ?? s;
}

export type ChangedLine = { name: string; before: string | null; after: string | null };

/** One line for each thing. null = that side was not saved. Things that stayed the same are left out. */
export function changedLines(before: unknown, after: unknown, day: Day = (d) => d): ChangedLine[] {
  const [b, a] = [before ?? null, after ?? null];
  if (b === null && a === null) return [];
  // A list, or one value alone (some settings): one line.
  if ((b !== null && !isObject(b)) || (a !== null && !isObject(a)))
    return [{ name: "Value", before: b === null ? null : valueOf(b, day), after: a === null ? null : valueOf(a, day) }];
  const [x, y] = [(b ?? {}) as Record<string, unknown>, (a ?? {}) as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])]
    .filter((k) => !HIDDEN.test(k))
    .filter((k) => b === null || a === null || (k in y && JSON.stringify(x[k]) !== JSON.stringify(y[k])))
    .map((k) => ({
      name: nameOf(k),
      before: b === null || !(k in x) ? null : valueOf(x[k], day),
      after: a === null || !(k in y) ? null : valueOf(y[k], day),
    }));
}
