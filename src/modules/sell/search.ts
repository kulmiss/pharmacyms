// The search of the counter. It runs on the computer: fast, and also without internet. Typing mistakes are fine.
import type { CounterProduct } from "@/modules/sales/counter-types";
import { plain } from "@/modules/products/rules";

export type Index = {
  list: CounterProduct[];
  byId: Map<string, CounterProduct>;
  byBarcode: Map<string, { product: CounterProduct; size: number }>;
  /** Every different word, and in which products it is. For typing mistakes. */
  words: Map<string, number[]>;
};

export function makeIndex(products: CounterProduct[]): Index {
  const list = [...products].sort((a, b) => a.name.localeCompare(b.name));
  const byBarcode: Index["byBarcode"] = new Map();
  const words: Index["words"] = new Map();
  list.forEach((p, i) => {
    for (const u of p.units) if (u.barcode) byBarcode.set(u.barcode, { product: p, size: u.size });
    for (const w of new Set(p.text.split(" "))) {
      const at = words.get(w);
      if (at) at.push(i);
      else words.set(w, [i]);
    }
  });
  return { list, byId: new Map(list.map((p) => [p.id, p])), byBarcode, words };
}

/**
 * The cursor was in a box for numbers when somebody scanned a product: the barcode is in that box now.
 * before = what was typed there before the scan. null = no barcode, only a number.
 */
export function scannedIn(index: Index, text: string): { before: string; code: string } | null {
  const t = text.trim();
  for (let i = 0; t.length - i >= SHORTEST_CODE; i++)
    if (index.byBarcode.has(t.slice(i))) return { before: t.slice(0, i), code: t.slice(i) };
  return /^\d{8,}$/.test(t) ? { before: "", code: t } : null;
}
const SHORTEST_CODE = 7; // a shorter one can be a real number

/** What the worker most likely means comes first. */
export function searchCounter(index: Index, q: string, max = 30): CounterProduct[] {
  const code = index.byBarcode.get(q.trim());
  if (code) return [code.product];
  const typed = plain(q).split(" ").filter(Boolean).slice(0, 8);
  if (!typed.length) return [];
  const hits: { p: CounterProduct; rank: number }[] = [];
  for (const p of index.list) {
    if (!typed.every((w) => p.text.includes(w))) continue;
    // 0 the name starts like this, 1 another word starts like this, 2 somewhere in a word
    const rank = p.text.startsWith(typed[0]) ? 0 : ` ${p.text}`.includes(` ${typed[0]}`) ? 1 : 2;
    hits.push({ p, rank });
  }
  if (hits.length) {
    const has = (p: CounterProduct) => (p.batches.some((b) => b.qty > 0) ? 0 : 1);
    return hits
      .sort((a, b) => a.rank - b.rank || has(a.p) - has(b.p) || a.p.name.localeCompare(b.p.name))
      .slice(0, max)
      .map((h) => h.p);
  }
  return near(index, typed, max);
}

/** Nothing found: words that look like the typed ones. Short words and numbers ("500") must be right. */
function near(index: Index, typed: string[], max: number) {
  const loose = typed.filter((w) => w.length >= 4 && !/\d/.test(w));
  const sure = typed.filter((w) => !loose.includes(w));
  if (!loose.length) return [];
  let found = null as Map<number, number> | null;
  for (const w of loose) {
    const mine = new Map<number, number>();
    const most = w.length >= 7 ? 3 : w.length >= 5 ? 2 : 1;
    for (const [word, at] of index.words) {
      const d = distance(w, word, most);
      if (d > most) continue;
      for (const i of at) if (d < (mine.get(i) ?? 99)) mine.set(i, d);
    }
    const before = found;
    found = before ? new Map([...mine].flatMap(([i, d]) => (before.has(i) ? [[i, d + before.get(i)!]] : []))) : mine;
  }
  const best = Math.min(...found!.values());
  return [...found!]
    .filter(([, d]) => d <= best + 1) // much worse than the best one is only noise
    .filter(([i]) => sure.every((w) => index.list[i].text.includes(w)))
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .slice(0, max)
    .map(([i]) => index.list[i]);
}

/**
 * How many letters are wrong, missing, too many, or in the wrong order. The typed word may be only the start of the
 * real word ("paracetm" for "paracetamol"). It stops early when there are more mistakes than "most".
 */
export function distance(typed: string, word: string, most: number): number {
  if (word.length < typed.length - most || word[0] === undefined) return most + 1;
  const n = Math.min(word.length, typed.length + most);
  let old: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= n; j++) {
      const same = typed[i - 1] === word[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + same);
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1])
        d = Math.min(d, old[j - 2] + 1);
      row.push(d);
      if (d < best) best = d;
    }
    if (best > most) return most + 1;
    [old, prev] = [prev, row];
  }
  // The best place to stop in the longer word. The first letter wrong is less likely.
  return Math.min(...prev) + (typed[0] === word[0] ? 0 : 0.5);
}

/** The same medicine from another maker, that is in stock now. The pharmacist decides. */
export function sameMedicine(index: Index, p: CounterProduct, inStock: (p: CounterProduct) => boolean) {
  const name = plain(p.generic);
  if (!name) return [];
  return index.list.filter((x) => x.id !== p.id && plain(x.generic) === name && inStock(x)).slice(0, 8);
}
