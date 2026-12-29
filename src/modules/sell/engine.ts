"use client";
// The heart of the selling page. It works like this:
// 1. The computer keeps the products of its branch. Searching and counting money happen here.
// 2. A sale is written on this computer first, then sent to the server.
// 3. The server says yes: done. The server says no (sold out, other price): the sale opens again, nothing was sold.
// 4. No answer: the sale stays here, marked "offline", and is sent later. It has its own id, so it is never saved twice.
import { useSyncExternalStore } from "react";
import type { ApiData } from "@/lib/api-types";
import { api, ClientError, errorText } from "@/lib/client";
import { receiptNumber, type SellEventInput } from "@/modules/sales/rules";
import type { CounterProduct } from "@/modules/sales/counter-types";
import type { GET as StartGet } from "@/app/api/v1/sell/start/route";
import type { GET as CatalogGet } from "@/app/api/v1/sell/catalog/route";
import type { POST as EventPost } from "@/app/api/v1/sell/event/route";
import { emptyCart, type Cart, type Pending } from "./cart";
import {
  allProducts,
  allReceipts,
  allWaiting,
  getKv,
  save,
  saveProducts,
  setKv,
  wait,
  type SavedReceipt,
  type Waiting,
} from "./idb";
import type { ReceiptData } from "./receipt";
import { makeIndex, type Index } from "./search";

export type Start = NonNullable<ApiData<typeof StartGet>["start"]>;
type Answer = ApiData<typeof EventPost>;
export type Register = { id: string; secret: string; letter: string; lastNumber: number };
export type LocalShift = { id: string; userId: string; userName: string; openedAt: string; openCash: number };
export type Held = { id: string; at: string; by: string; note: string; cart: Cart; total: number };

type State = {
  /** The things from this computer are loaded. */
  ready: boolean;
  /** This computer cannot keep anything (private window, full disk). */
  broken: string | null;
  register: Register | null;
  start: Start | null;
  index: Index;
  hasProducts: boolean;
  /** false = the last request got no answer. */
  online: boolean;
  /** The login ended: waiting sales cannot go. */
  loggedOut: boolean;
  waiting: Waiting[];
  pending: Pending;
  shift: LocalShift | null;
  cart: Cart;
  held: Held[];
  receipts: SavedReceipt[];
  /** How many ms the clock of this computer is wrong. 0 = right. */
  clock: number;
  /** The last time the server answered. */
  lastSync: string | null;
  /** The unit that was sold last, and how often: for the first tap and for "Often sold". */
  often: Record<string, { size: number; n: number }>;
  /** The shift was closed just now. The page changes at that moment, so the result is kept here until it was read. */
  closed: { result: ShiftResult } | null;
};
export type ShiftResult = Extract<Answer, { shift: unknown }>["shift"] | null;

/** The time with the clock of the server. An old computer can be days wrong: then sales had the wrong day. */
export const nowHere = () => new Date(Date.now() + state.clock);
const clockOf = (serverNow: string) => {
  const off = Date.parse(serverNow) - Date.now();
  return Math.abs(off) > 60_000 ? off : 0; // small differences are only the time of the answer
};

/** Works on http too (crypto.randomUUID does not). */
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

let state: State = {
  ready: false,
  broken: null,
  register: null,
  start: null,
  index: makeIndex([]),
  hasProducts: false,
  online: true,
  loggedOut: false,
  waiting: [],
  pending: new Map(),
  shift: null,
  cart: emptyCart("empty-cart"),
  held: [],
  receipts: [],
  clock: 0,
  lastSync: null,
  often: {},
  closed: null,
};
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
}
const first = state;
export const useSell = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => state,
    () => first,
  );
export const sellState = () => state;

const pendingOf = (list: Waiting[]): Pending => {
  const out: Pending = new Map();
  for (const w of list)
    if (w.event.type === "sale")
      for (const l of w.event.data.lines) out.set(l.productId, (out.get(l.productId) ?? 0) + l.qty * l.unitSize);
  return out;
};
const setWaiting = (waiting: Waiting[]) => set({ waiting, pending: pendingOf(waiting) });

// ---------- Start ----------
let loading: Promise<void> | null = null;
/** Loads what this computer keeps. Then asks the server for news. */
export function loadCounter() {
  return (loading ??= load().catch((e) => {
    loading = null;
    set({ ready: true, broken: errorText(e) });
  }));
}
async function load() {
  const [register, start, products, waiting, shift, cart, held, receipts, lastSync, often, clock] = await Promise.all([
    getKv<Register>("register"),
    getKv<Start>("start"),
    allProducts(),
    allWaiting(),
    getKv<LocalShift | null>("shift"),
    getKv<Cart>("cart"),
    getKv<Held[]>("held"),
    allReceipts(),
    getKv<string>("lastSync"),
    getKv<State["often"]>("often"),
    getKv<number>("clock"),
  ]);
  set({
    register: register ?? null,
    start: start ?? null,
    index: makeIndex(products),
    hasProducts: products.length > 0,
    waiting,
    pending: pendingOf(waiting),
    shift: shift ?? null,
    cart: cart ?? emptyCart(newId()),
    held: held ?? [],
    receipts: newestFirst(receipts),
    clock: clock ?? 0,
    lastSync: lastSync ?? null,
    often: often ?? {},
    broken: null,
    ready: true,
  });
}
const newestFirst = (list: SavedReceipt[]) => [...list].sort((a, b) => b.at.localeCompare(a.at));

const headers = (r = state.register) => ({ "x-register": r?.id ?? "", "x-register-secret": r?.secret ?? "" });
const noAnswer = (e: unknown) => e instanceof ClientError && (e.status === 0 || e.status >= 500);

/** This computer sells for the first time. */
export async function setupComputer(branchId: string | null, name: string, key: { key: string }) {
  const r = await api<{ register: { id: string; letter: string }; secret: string }>("/sell/register", {
    body: { branchId, name },
    once: key,
  });
  const register: Register = { ...r.register, secret: r.secret, lastNumber: 0 };
  await setKv("register", register);
  set({ register });
  void navigator.storage?.persist?.().catch(() => {}); // ask the browser never to clean this up
  await sync(true);
}

// ---------- News from the server ----------
let syncing: Promise<void> | null = null;
/** Sends what waits, then loads what changed. all = every product again. */
export function sync(all = false): Promise<void> {
  if (syncing && !all) return syncing;
  const before = syncing;
  const mine: Promise<void> = (async () => {
    await before?.catch(() => {});
    await flush();
    await news(all);
  })().finally(() => {
    if (syncing === mine) syncing = null;
  });
  return (syncing = mine);
}
async function news(all: boolean) {
  if (!state.register) return;
  const seen = changes;
  try {
    const { start } = await api<ApiData<typeof StartGet>>("/sell/start", { headers: headers(), stay: true });
    if (!start) {
      // The server does not know this computer (a new database). Never forget sales that still wait.
      if (state.waiting.length) return set({ online: true });
      await save(["kv", "products"], async (s) => {
        for (const k of ["register", "start", "shift", "since", "lastSync"]) s("kv").delete(k);
        s("products").clear();
      });
      return set({ online: true, register: null, start: null, shift: null, index: makeIndex([]), hasProducts: false });
    }
    const lastSync = new Date().toISOString();
    // Something waits here, or happened while we asked: then this computer knows more about its shift than the server.
    const shift = state.waiting.length || seen !== changes ? state.shift : start.shift;
    const register = await save(["kv"], async (s) => {
      const now = (await wait(s("kv").get("register"))) as Register;
      const next = { ...now, lastNumber: Math.max(now.lastNumber, start.register.lastNumber) };
      s("kv").put(next, "register");
      s("kv").put(start, "start");
      s("kv").put(shift, "shift");
      s("kv").put(lastSync, "lastSync");
      s("kv").put(clockOf(start.now), "clock");
      return next;
    });
    const clock = clockOf(start.now);
    set({ start, shift, register, clock, online: true, loggedOut: false });
    const since = all ? undefined : await getKv<string>("since");
    const c = await api<ApiData<typeof CatalogGet>>(
      `/sell/catalog${since ? `?since=${encodeURIComponent(since)}` : ""}`,
      { headers: headers(), stay: true },
    );
    await saveProducts(c.all, c.products, c.gone);
    await setKv("since", c.next);
    showProducts(c.products, c.gone, c.all);
    set({ lastSync });
  } catch (e) {
    if (noAnswer(e)) return set({ online: false });
    if (e instanceof ClientError && e.status === 401) return set({ loggedOut: true });
    throw e;
  }
}
function showProducts(list: CounterProduct[], gone: string[] = [], all = false) {
  if (!all && !list.length && !gone.length) return;
  const now = all ? new Map<string, CounterProduct>() : new Map(state.index.byId);
  let names = all || gone.some((id) => now.has(id));
  for (const p of list) {
    const old = now.get(p.id);
    // Only the stock changed (after each sale): the search words stay, so we do not build them again.
    if (!old || JSON.stringify({ ...old, batches: 0 }) !== JSON.stringify({ ...p, batches: 0 })) names = true;
    now.set(p.id, p);
  }
  for (const id of gone) now.delete(id);
  if (names) return set({ index: makeIndex([...now.values()]), hasProducts: now.size > 0 });
  const fresh = new Map(list.map((p) => [p.id, p]));
  set({ index: { ...state.index, byId: now, list: state.index.list.map((p) => fresh.get(p.id) ?? p) } });
}

// ---------- Sending ----------
let sending = false;
/**
 * Only one window of this computer sends at a time, so everything arrives in the right order. We wait a moment for the
 * other one. busy = it takes too long.
 */
async function alone<T>(run: () => Promise<T>, busy: () => T | Promise<T>, ms = 3000): Promise<T> {
  if (navigator.locks) {
    let mine = false;
    try {
      return (await navigator.locks.request("pharmacyms-send", { signal: AbortSignal.timeout(ms) }, () => {
        mine = true;
        return run();
      })) as T;
    } catch (e) {
      if (mine) throw e;
      return busy();
    }
  }
  for (let i = 0; sending && i < ms / 50; i++) await new Promise((ok) => setTimeout(ok, 50));
  if (sending) return busy();
  sending = true;
  try {
    return await run();
  } finally {
    sending = false;
  }
}

/** A customer waits: after this time we go on without the server. */
export const LIVE_WAIT_MS = 8000;
const post = (event: SellEventInput, ms: number) =>
  Promise.race([
    api<Answer>("/sell/event", { body: event, headers: headers(), stay: true }),
    new Promise<never>((_, no) => setTimeout(() => no(new ClientError(0, "No answer.")), ms)),
  ]);
/** Counts what happened here, so news from before does not write over it. */
let changes = 0;
const asOffline = (e: SellEventInput): SellEventInput =>
  e.type === "sale" ? { ...e, data: { ...e.data, offline: true } } : e;

export type Sent = { saved: true; answer: Answer } | { saved: false };
/**
 * Writes one thing on this computer and tries to send it. "write" runs in the same step, so the sale, its number and
 * the empty cart are saved together or not at all. Throws when the server says no: then nothing happened.
 */
async function submit(
  event: SellEventInput,
  write: (kv: IDBObjectStore, s: { receipts: IDBObjectStore }) => void,
): Promise<Sent> {
  changes++;
  const behind = state.waiting.length > 0; // older things first
  const seq = await save(["kv", "queue", "receipts"], async (s) => {
    write(s("kv"), { receipts: s("receipts") });
    return (await wait(s("queue").add({ event: behind ? asOffline(event) : event }))) as number;
  });
  const keep = async (): Promise<Sent> => {
    await save(["queue"], async (s) => void s("queue").put({ seq, event: asOffline(event) }));
    setWaiting(await allWaiting());
    return { saved: false };
  };
  if (behind) {
    setWaiting(await allWaiting());
    void sync().catch(() => {});
    return { saved: false };
  }
  return alone(async () => {
    if (!navigator.onLine) {
      set({ online: false });
      return keep();
    }
    try {
      const answer = await post(event, LIVE_WAIT_MS);
      await done(seq, answer);
      return { saved: true as const, answer };
    } catch (e) {
      if (noAnswer(e)) {
        set({ online: false });
        return keep();
      }
      await save(["queue"], async (s) => void s("queue").delete(seq));
      throw e;
    }
  }, keep);
}
async function done(seq: number, answer: Answer) {
  const products = answer.type === "sale" ? answer.products : [];
  await save(["queue", "products"], async (s) => {
    s("queue").delete(seq);
    for (const p of products) s("products").put(p);
  });
  setWaiting(state.waiting.filter((w) => w.seq !== seq));
  showProducts(products);
  set({ online: true });
}

/** Sends everything that waits, in order. A thing that the server refuses stays here, and a person must look at it. */
async function flush() {
  if (!state.register) return;
  await alone(
    async () => {
      for (const w of await allWaiting()) {
        if (w.error) continue;
        try {
          await done(w.seq, await post(asOffline(w.event), 30_000));
        } catch (e) {
          const status = e instanceof ClientError ? e.status : 0;
          if (status === 401) return set({ loggedOut: true });
          if (status === 0 || status === 503 || status === 429) return set({ online: status !== 0 });
          const tries = (w.tries ?? 0) + 1;
          // A mistake of the server can be gone the next time. After 5 times, the others go first.
          const error = status < 500 || tries >= 5 ? errorText(e) : undefined;
          await save(["queue"], async (s) => void s("queue").put({ ...w, tries, error }));
          if (!error) return;
        }
      }
    },
    () => {},
  );
  setWaiting(await allWaiting());
}
/** After a person looked at it: try the refused ones again. */
export async function tryAgain() {
  await save(["queue"], async (s) => {
    for (const w of (await wait(s("queue").getAll())) as Waiting[])
      if (w.error) s("queue").put({ seq: w.seq, event: w.event });
  });
  setWaiting(await allWaiting());
  await sync();
}

// ---------- The open sale ----------
export function setCart(change: (c: Cart) => Cart) {
  const cart = change(state.cart);
  if (cart === state.cart) return;
  set({ cart });
  void setKv("cart", cart).catch(() => {});
}
export const clearCart = () => setCart(() => emptyCart(newId()));

export async function holdCart(note: string, total: number) {
  const h: Held = {
    id: newId(),
    at: nowHere().toISOString(),
    by: state.start?.worker.name ?? "",
    note,
    cart: state.cart,
    total,
  };
  const cart = emptyCart(newId());
  const held = await save(["kv"], async (s) => {
    const all = [h, ...((await wait(s("kv").get("held"))) ?? [])] as Held[];
    s("kv").put(all, "held");
    s("kv").put(cart, "cart");
    return all;
  });
  set({ held, cart });
}
/** Opens a held sale. The sale on the screen now (if any) goes on hold, so nothing is lost. */
export async function openHeld(id: string, totalNow: number) {
  const now = state.cart;
  const out = await save(["kv"], async (s) => {
    const all = ((await wait(s("kv").get("held"))) ?? []) as Held[];
    const h = all.find((x) => x.id === id);
    if (!h) throw new Error("This sale was opened in another window already.");
    let held = all.filter((x) => x.id !== id);
    if (now.lines.length)
      held = [
        {
          id: newId(),
          at: nowHere().toISOString(),
          by: state.start?.worker.name ?? "",
          note: "",
          cart: now,
          total: totalNow,
        },
        ...held,
      ];
    s("kv").put(held, "held");
    s("kv").put(h.cart, "cart");
    return { held, cart: h.cart };
  });
  set(out);
}
export async function dropHeld(id: string) {
  const held = await save(["kv"], async (s) => {
    const all = (((await wait(s("kv").get("held"))) ?? []) as Held[]).filter((x) => x.id !== id);
    s("kv").put(all, "held");
    return all;
  });
  set({ held });
}

// ---------- Selling ----------
type SaleEvent = Extract<SellEventInput, { type: "sale" }>["data"];
export type NewSale = Omit<SaleEvent, "id" | "number" | "shiftId" | "at" | "worker" | "offline">;
const KEEP_RECEIPTS = 200;

/** Saves the open sale. Gives the receipt. Throws when the server says no: then the sale is open again. */
export async function finishSale(sale: NewSale, receipt: Omit<ReceiptData, "number" | "at">) {
  const { register, shift, start, cart } = state;
  if (!register || !shift || !start) throw new Error("Please open a shift first.");
  const at = nowHere().toISOString();
  const often = { ...state.often };
  for (const l of cart.lines) often[l.productId] = { size: l.size, n: (often[l.productId]?.n ?? 0) + 1 };
  // The number: always one more than the last one of this computer, also with two windows open.
  const n = await save(["kv"], async (s) => {
    const r = (await wait(s("kv").get("register"))) as Register;
    const next = r.lastNumber + 1;
    s("kv").put({ ...r, lastNumber: next }, "register");
    return next;
  });
  const number = receiptNumber(register.letter, n);
  const saved: SavedReceipt = { ...receipt, id: cart.id, number, at };
  const empty = emptyCart(newId());
  const event: SellEventInput = {
    type: "sale",
    data: {
      ...sale,
      id: cart.id,
      number,
      shiftId: shift.id,
      at,
      worker: { id: start.worker.id, token: start.worker.token },
    },
  };
  let sent: Sent;
  try {
    sent = await submit(event, (kv, s) => {
      kv.put(empty, "cart");
      kv.put(often, "often");
      s.receipts.put(saved);
    });
  } catch (e) {
    if (e instanceof ClientError && e.status === 401) set({ loggedOut: true });
    // Refused: the sale opens again, and the number is free again.
    await save(["kv", "receipts"], async (s) => {
      s("receipts").delete(saved.id);
      s("kv").put(cart, "cart");
      const r = (await wait(s("kv").get("register"))) as Register;
      if (r.lastNumber === n) s("kv").put({ ...r, lastNumber: n - 1 }, "register");
    });
    void sync().catch(() => {}); // the prices and the stock of now
    throw e;
  }
  const receipts = newestFirst([saved, ...state.receipts]);
  set({ cart: empty, often, receipts: receipts.slice(0, KEEP_RECEIPTS) });
  const old = receipts.slice(KEEP_RECEIPTS);
  if (old.length) void save(["receipts"], async (s) => old.forEach((r) => s("receipts").delete(r.id))).catch(() => {});
  return { receipt: saved, waits: !sent.saved };
}

export async function openShiftHere(openCash: number) {
  const { start } = state;
  if (!start) throw new Error("Please wait. The page is still loading.");
  const shift: LocalShift = {
    id: newId(),
    userId: start.worker.id,
    userName: start.worker.name,
    openedAt: nowHere().toISOString(),
    openCash,
  };
  try {
    await submit(
      {
        type: "open",
        data: {
          id: shift.id,
          at: shift.openedAt,
          openCash,
          worker: { id: start.worker.id, token: start.worker.token },
        },
      },
      (kv) => void kv.put(shift, "shift"),
    );
  } catch (e) {
    await setKv("shift", state.shift);
    void sync().catch(() => {}); // another window may have opened it
    throw e;
  }
  set({ shift });
}

/** The difference is in state.closed. No internet: result null, the server counts it later. */
export async function closeShiftHere(countedCash: number, note: string) {
  const { start, shift } = state;
  if (!start || !shift) throw new Error("There is no open shift.");
  let sent: Sent;
  try {
    sent = await submit(
      {
        type: "close",
        data: {
          id: shift.id,
          at: nowHere().toISOString(),
          countedCash,
          note,
          worker: { id: start.worker.id, token: start.worker.token },
        },
      },
      (kv) => void kv.put(null, "shift"),
    );
  } catch (e) {
    await setKv("shift", shift);
    throw e;
  }
  set({ shift: null, closed: { result: sent.saved && sent.answer.type !== "sale" ? sent.answer.shift : null } });
}
export const closeRead = () => set({ closed: null });
