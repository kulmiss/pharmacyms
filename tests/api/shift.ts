// A new computer at the counter with an open shift, for tests that need sales. Everything goes through the real API.
import { randomUUID } from "crypto";
import { expect } from "vitest";
import { saleMoney } from "../../src/lib/sale";
import { call, login, PHONES } from "./helpers";

type Register = { id: string; head: Record<string, string>; letter: string; n: number };
const now = () => new Date().toISOString();

/** A computer of Main Street, with an open shift of the cashier and 100 in the cash box. */
export async function openBox(): Promise<Register> {
  const cashier = await login(PHONES.cashier);
  const worker = { id: (await call(cashier, "GET", "/auth/me")).data.user.id, token: "" };
  const r = (await call(cashier, "POST", "/sell/register", { name: "test" })).data;
  const box = {
    id: randomUUID() as string,
    head: { "x-register": r.register.id, "x-register-secret": r.secret },
    letter: r.register.letter,
    n: 0,
  };
  const data = { id: box.id, at: now(), worker, openCash: 100 };
  const res = await call(cashier, "POST", "/sell/event", { type: "open", data }, box.head);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return box;
}

export type Line = { productId: string; unitSize: number; qty: number; price: number; taxPercent: number };
export async function sellLines(
  box: Register,
  items: Line[],
  discount = 0,
  { inside = true, decimals = 2 }: { inside?: boolean; decimals?: number } = {},
) {
  const cashier = await login(PHONES.cashier);
  const worker = { id: (await call(cashier, "GET", "/auth/me")).data.user.id, token: "" };
  const lines = items.map((l) => ({ ...l, name: "x", unitName: "unit" }));
  const { total } = saleMoney(lines, discount, inside, decimals);
  const data = {
    id: randomUUID() as string,
    number: `${box.letter}-${String(++box.n).padStart(6, "0")}`,
    shiftId: box.id,
    at: now(),
    // Sold without internet: then it is always kept, also with a big discount.
    offline: discount > 0,
    worker,
    lines,
    discount,
    tax: { name: "VAT", inside },
    total,
    payments: [{ kind: "CASH", amount: total, given: total }],
  };
  const res = await call(cashier, "POST", "/sell/event", { type: "sale", data }, box.head);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return data.id;
}

/** Closes a new shift. diff = how much is too much (or too little, below 0). */
export async function closeWithDifference(diff: number) {
  const box = await openBox();
  const res = await call(await login(PHONES.manager), "POST", `/shifts/${box.id}`, { countedCash: 100 + diff });
  expect(res.status).toBe(200);
  return box;
}
