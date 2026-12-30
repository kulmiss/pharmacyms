// Counting in units: box, strip, pill. Plain rules with no database, so the counter and the server count the same.
// The system counts everything in the smallest unit (size 1). A box of 10 strips with 10 pills has size 100.
export type Unit = { name: string; size: number };

const WORDS: Record<string, string> = { box: "boxes" };
/** "2 strips", "1 box", "3 boxes". The names are typed by the pharmacy, so we only know the simple rules of English. */
export function unitCount(n: number, name: string) {
  if (Math.abs(n) === 1) return `${n} ${name}`;
  const low = name.toLowerCase();
  if (WORDS[low]) return `${n} ${name[0]}${WORDS[low].slice(1)}`;
  // "ml", "500 g", "PCS" and names that already end with "s" stay the same.
  if (/s$|^(ml|g|kg|mg|l|cm|m)$|[^a-z)]$/i.test(name)) return `${n} ${name}`;
  if (/(x|ch|sh)$/.test(low)) return `${n} ${name}es`;
  if (/[^aeiou]y$/.test(low)) return `${n} ${name.slice(0, -1)}ies`;
  return `${n} ${name}s`;
}

/** "strip" -> "strips", "box" -> "boxes". */
export const unitsName = (name: string) => unitCount(2, name).slice(2);

/** From the biggest unit to the smallest one. */
export const bigFirst = <T extends Unit>(units: T[]) => [...units].sort((a, b) => b.size - a.size);

/** 324 with box (100), strip (10), pill (1) → [3 box, 2 strip, 4 pill]. Units with 0 are left out. */
export function splitUnits<T extends Unit>(base: number, units: T[]) {
  const out: { unit: T; n: number }[] = [];
  let rest = Math.abs(Math.trunc(base));
  for (const unit of bigFirst(units)) {
    const n = Math.floor(rest / unit.size);
    if (n) out.push({ unit, n });
    rest -= n * unit.size;
  }
  return out;
}

/** 324 → "3 boxes, 2 strips, 4 pills". 0 → "0 pills". Below zero: "minus 2 strips". */
export function formatStock(base: number, units: Unit[]) {
  const parts = splitUnits(base, units);
  if (!parts.length) return unitCount(0, bigFirst(units).at(-1)?.name ?? "piece");
  return `${base < 0 ? "minus " : ""}${parts.map((p) => unitCount(p.n, p.unit.name)).join(", ")}`;
}

/**
 * The units on the day of an old sale or order: its own unit, and the smaller ones of now. The maker can change the box
 * from 100 to 50 pills. Then "box" is there one time only, with the number of that day.
 */
export const unitsThen = (own: Unit, now: Unit[]): Unit[] => [
  own,
  ...bigFirst(now).filter(
    (u) => u.size < own.size && (u.size === 1 || u.name.toLowerCase() !== own.name.toLowerCase()),
  ),
];

/**
 * An old order in the units of now. 3 boxes of 100, and a box has 50 now: 6 boxes. No unit fits: the smallest one.
 * "units" starts with the biggest one.
 */
export function inUnitsOfNow(base: number, size: number, units: Unit[]) {
  const same = units.find((u) => u.size === size);
  const unit = same && base % size === 0 ? same : (!same && units.find((u) => base % u.size === 0)) || units.at(-1)!;
  return { size: unit.size, qty: base / unit.size };
}

/** What is wrong with the units of a product, in easy words, or null. */
export function unitsProblem(units: Unit[]): string | null {
  if (!units.length) return "A product needs at least one unit, like pill or piece.";
  const names = units.map((u) => u.name.trim().toLowerCase());
  if (names.some((n) => !n)) return "Please type a name for each unit, like box, strip or pill.";
  if (new Set(names).size < names.length) return "Two units have the same name.";
  if (units.some((u) => !Number.isInteger(u.size) || u.size < 1 || u.size > 1_000_000))
    return "The number in a unit must be a whole number from 1 to 1,000,000.";
  const list = bigFirst(units);
  if (list.at(-1)!.size !== 1) return "One unit must be the smallest one (1).";
  for (let i = 1; i < list.length; i++) {
    if (list[i].size === list[i - 1].size)
      return `"${list[i - 1].name}" and "${list[i].name}" have the same number. A bigger unit must have at least 2 of the smaller one.`;
    if (list[i - 1].size % list[i].size !== 0)
      return `"${list[i - 1].name}" must have a whole number of "${list[i].name}".`;
  }
  return null;
}
