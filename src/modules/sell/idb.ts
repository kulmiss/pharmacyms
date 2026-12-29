"use client";
// What the computer at the counter keeps by itself (IndexedDB): products, sales that wait, the open sale.
import type { SellEventInput } from "@/modules/sales/rules";
import type { CounterProduct } from "@/modules/sales/counter-types";
import type { ReceiptData } from "./receipt";

export type Waiting = {
  seq: number;
  event: SellEventInput;
  /** The server said no, and why. It stays here until a person looks at it. */
  error?: string;
  tries?: number;
};
export type SavedReceipt = ReceiptData & { id: string };

let open: Promise<IDBDatabase> | null = null;
function database() {
  return (open ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("pharmacyms-counter", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("kv");
      r.result.createObjectStore("products", { keyPath: "id" });
      r.result.createObjectStore("queue", { keyPath: "seq", autoIncrement: true });
      r.result.createObjectStore("receipts", { keyPath: "id" });
    };
    r.onsuccess = () => {
      r.result.onclose = () => (open = null);
      ok(r.result);
    };
    r.onerror = () => {
      open = null;
      no(r.error);
    };
  }));
}

type Store = "kv" | "products" | "queue" | "receipts";
export const wait = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

/** The words of the browser do not help a worker. */
const plain = (e: unknown) =>
  e instanceof DOMException && e.name === "QuotaExceededError"
    ? new Error("This computer is full, so nothing can be saved here. Please delete old files on it, then try again.")
    : e;

/** All or nothing. It is ready only when the computer really wrote it to the disk. */
export async function save<T>(stores: Store[], work: (s: (name: Store) => IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await database();
  const tx = db.transaction(stores, "readwrite", { durability: "strict" });
  const done = new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(plain(tx.error) ?? new Error("This computer could not save."));
  });
  done.catch(() => {}); // the error comes out below
  let out: T;
  try {
    out = await work((name) => tx.objectStore(name));
  } catch (e) {
    try {
      tx.abort();
    } catch {}
    throw plain(e);
  }
  await done;
  return out;
}

const read = async (store: Store) => (await database()).transaction(store).objectStore(store);
export const getKv = async <T>(key: string) => wait((await read("kv")).get(key)) as Promise<T | undefined>;
export const setKv = (key: string, value: unknown) =>
  save(["kv"], async (s) => void (await wait(s("kv").put(value, key))));
export const allProducts = async () => wait((await read("products")).getAll()) as Promise<CounterProduct[]>;
export const allWaiting = async () => wait((await read("queue")).getAll()) as Promise<Waiting[]>;
export const allReceipts = async () => wait((await read("receipts")).getAll()) as Promise<SavedReceipt[]>;

export const saveProducts = (all: boolean, list: CounterProduct[], gone: string[]) =>
  save(["products"], async (s) => {
    const p = s("products");
    if (all) await wait(p.clear());
    for (const x of list) p.put(x);
    for (const id of gone) p.delete(id);
  });
