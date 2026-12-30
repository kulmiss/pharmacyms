// The selling page without a page: the open sale, the search with typing mistakes, the payment and the receipt.
import { describe, expect, it } from "vitest";
import {
  addToCart,
  cashIdeas,
  changeLine,
  emptyCart,
  firstUnit,
  newestCart,
  nextExpiry,
  payPlan,
  stockOf,
  viewCart,
  type Cart,
  type PlacePay,
  type Rules,
} from "@/modules/sell/cart";
import { receiptHtml, type ReceiptData, type ReceiptLook } from "@/modules/sell/receipt";
import { distance, makeIndex, sameMedicine, scannedIn, searchCounter } from "@/modules/sell/search";
import { searchTextOf } from "@/modules/products/rules";
import type { CounterProduct } from "@/modules/sales/counter-types";

const TODAY = "2026-12-29";
let n = 0;
function product(name: string, more: Partial<CounterProduct> = {}): CounterProduct {
  const p = { generic: "", brand: "", form: "Tablet", ...more };
  return {
    id: `p${++n}`,
    name,
    group: "",
    shelf: "A1",
    paper: false,
    tax: null,
    units: [
      { name: "box", size: 100, price: 100, sell: true, barcode: `600${n}100` },
      { name: "strip", size: 10, price: 11, sell: true, barcode: null },
      { name: "pill", size: 1, price: 1.2, sell: true, barcode: null },
    ],
    batches: [{ id: `b${n}`, no: "1", expiry: "2027-12-31", qty: 345 }],
    text: searchTextOf({ name, strength: "", generic: p.generic, brand: p.brand, form: p.form }),
    ...p,
  };
}
const painex = product("Painex 500 mg", { generic: "Paracetamol" });
const other = product("Febrol 500 mg", { generic: "Paracetamol" });
const amox = product("Amoxil 250 mg", { generic: "Amoxicillin", paper: true });
const empty = product("Dolo 650 mg", { generic: "Paracetamol", batches: [] });
const all = [painex, other, amox, empty];
const index = makeIndex(all);
const names = (q: string) => searchCounter(index, q).map((p) => p.name);

describe("search on the computer", () => {
  it("by name, by general name, by a part, and with typing mistakes", () => {
    expect(names("painex")).toEqual(["Painex 500 mg"]);
    expect(names("PARA")).toEqual(["Febrol 500 mg", "Painex 500 mg", "Dolo 650 mg"]); // out of stock comes last
    for (const q of ["paracetmol", "paracetomol", "parcetamol", "paracteamol", "paracetam"])
      expect(names(q), q).toContain("Painex 500 mg");
    expect(names("amoxicilin")).toEqual(["Amoxil 250 mg"]);
    expect(names("amoksil")).toEqual(["Amoxil 250 mg"]);
    expect(names("painx 500")).toEqual(["Painex 500 mg"]);
    expect(names("painx 650")).toEqual([]); // numbers must be right
    expect(names("zzzzzz")).toEqual([]);
    expect(names("   ")).toEqual([]);
  });
  it("by barcode, and the unit of the barcode", () => {
    const code = painex.units[0].barcode!;
    expect(names(code)).toEqual(["Painex 500 mg"]);
    expect(index.byBarcode.get(code)).toMatchObject({ size: 100 });
  });
  it("counts mistakes", () => {
    expect(distance("abcd", "abcd", 2)).toBe(0);
    expect(distance("abdc", "abcd", 2)).toBe(1); // two letters in the wrong order = one mistake
    expect(distance("abc", "abcdefgh", 2)).toBe(0); // only the start
    expect(distance("xyz", "abcdefgh", 2)).toBeGreaterThan(2);
  });
  it("the same medicine that is in stock", () => {
    const inStock = (p: CounterProduct) => stockOf(p, new Map()) > 0;
    expect(sameMedicine(index, empty, inStock).map((p) => p.name)).toEqual(["Febrol 500 mg", "Painex 500 mg"]);
    expect(sameMedicine(index, { ...empty, generic: "" }, inStock)).toEqual([]);
  });
  it("is fast with 20,000 products", () => {
    const big = makeIndex(
      Array.from({ length: 20_000 }, (_, i) => product(`Item${i % 977} ${(i * 7919).toString(36)}ol`, { id: `x${i}` })),
    );
    const t = performance.now();
    for (const q of ["item5", "itme12", "paracetamol", "ol", "abcdefgh"]) searchCounter(big, q);
    expect((performance.now() - t) / 5).toBeLessThan(150);
  });
});

const RULES: Rules = { tax: { on: true, percent: 15, inside: true }, decimals: 2, blockExpired: false, maxDiscount: 5 };
const view = (cart: Cart, rules: Partial<Rules> = {}, pending = new Map<string, number>(), list = all) =>
  viewCart(cart, new Map(list.map((p) => [p.id, p])), pending, TODAY, { ...RULES, ...rules });

describe("the open sale", () => {
  it("discounts are turned off: an old discount in the open sale does not stop the sale", () => {
    const cart: Cart = {
      ...addToCart(emptyCart("c"), painex.id, 10, "k"),
      off: { kind: "percent", text: "50", why: "" },
    };
    const v = view(cart, { noDiscount: true });
    expect(v.money).toMatchObject({ discount: 0, total: 11 });
    expect([v.needsManager, v.badDiscount]).toEqual([false, false]);
    expect(view(cart).needsManager).toBe(true);
  });
  it("the example: 2 strips and 4 pills = 26.80", () => {
    let c = addToCart(emptyCart("s"), painex.id, 10, "a");
    c = addToCart(c, painex.id, 10, "b"); // the same again: one more
    c = addToCart(c, painex.id, 1, "c", 4);
    expect(c.lines.map((l) => [l.size, l.qty])).toEqual([
      [1, 4],
      [10, 2],
    ]);
    expect(view(c).money).toMatchObject({ total: 26.8, tax: 3.5 });
    expect(view(c, { tax: { on: true, percent: 15, inside: false } }).money.total).toBe(30.82);
    expect(view(c, { tax: { on: false, percent: 15, inside: true } }).money.tax).toBe(0);
  });
  it("two lines of one product share the stock, and what waits here counts too", () => {
    let c = addToCart(emptyCart("s"), painex.id, 100, "a", 3);
    c = addToCart(c, painex.id, 1, "b", 45);
    expect(view(c).lines.map((l) => l.missing)).toEqual([0, 0]);
    expect(view(changeLine(c, "b", { qty: 46 })).lines.reduce((s, l) => s + l.missing, 0)).toBe(1);
    expect(view(c, {}, new Map([[painex.id, 5]])).lines.reduce((s, l) => s + l.missing, 0)).toBe(5);
    expect(stockOf(painex, new Map([[painex.id, 5]]))).toBe(340);
  });
  it("expired: stops until the worker says yes, or always when the pharmacy blocks it", () => {
    const old = product("Old", {
      batches: [
        { id: "good", no: "", expiry: "2026-12-29", qty: 2 }, // today is the last good day
        { id: "bad", no: "", expiry: "2026-12-28", qty: 5 },
      ],
    });
    const c = addToCart(emptyCart("s"), old.id, 1, "a", 2);
    expect(view(c, {}, undefined, [old]).lines[0].stop).toBeNull();
    const more = changeLine(c, "a", { qty: 3 });
    expect(view(more, {}, undefined, [old]).lines[0]).toMatchObject({ stop: "expired", expired: "2026-12-28" });
    const ok = changeLine(more, "a", { expiredOk: true });
    expect(view(ok, {}, undefined, [old]).lines[0].stop).toBeNull();
    expect(view(ok, { blockExpired: true }, undefined, [old]).lines[0].stop).toBe("blocked");
    expect(nextExpiry(old, new Map(), TODAY)).toBe("2026-12-29");
    expect(nextExpiry(old, new Map([[old.id, 2]]), TODAY)).toBe("2026-12-28");
  });
  it("a product that is gone or has no price stops the sale", () => {
    expect(view(addToCart(emptyCart("s"), "nope", 1, "a")).lines[0].stop).toBe("gone");
    const free = product("Free", { units: [{ name: "pill", size: 1, price: 0, sell: true, barcode: null }] });
    expect(view(addToCart(emptyCart("s"), free.id, 1, "a"), {}, undefined, [free]).lines[0].stop).toBe("price");
    expect(firstUnit(free)).toBeNull();
    expect(firstUnit(painex)!.name).toBe("strip");
    expect(firstUnit(painex, 1)!.name).toBe("pill");
  });
  it("discount: the limit, the yes of a manager only for this sum, and wrong numbers", () => {
    const c = addToCart(emptyCart("s"), painex.id, 100, "a");
    const off = (text: string, kind: "percent" | "money" = "percent"): Cart => ({ ...c, off: { kind, text, why: "" } });
    expect(view(off("5"))).toMatchObject({ needsManager: false, money: { total: 95 } });
    expect(view(off("5,5"))).toMatchObject({ needsManager: true, money: { total: 94.5 } });
    expect(view(off("7", "money"))).toMatchObject({ needsManager: true, money: { total: 93 } });
    const yes = { ...off("10"), approval: { id: "m", name: "M", token: "t", subtotal: 100, discount: 10 } };
    expect(view(yes)).toMatchObject({ needsManager: false, approved: true });
    expect(view(changeLine(yes, "a", { qty: 2 }))).toMatchObject({ needsManager: true, approved: false });
    for (const t of ["101", "-1", "abc"])
      expect(view(off(t))).toMatchObject({ badDiscount: true, money: { total: 100 } });
    expect(view(off("101", "money")).badDiscount).toBe(true);
  });
});

describe("payment", () => {
  const place = (amount: string, number = "X1"): PlacePay => ({
    key: "k",
    kind: "MOBILE",
    placeId: "m",
    name: "Mobile",
    amount,
    number,
  });
  it("cash takes the rest", () => {
    expect(payPlan(26.8, [], "", 2)).toMatchObject({ cash: 26.8, given: 26.8, change: 0, problem: null });
    expect(payPlan(26.8, [], "50", 2)).toMatchObject({ change: 23.2, problem: null });
    expect(payPlan(26.8, [], "20", 2).problem).toContain("not enough");
    expect(payPlan(26.8, [place("20")], "10", 2)).toMatchObject({ cash: 6.8, change: 3.2, problem: null });
    expect(payPlan(26.8, [place("26.8")], "", 2)).toMatchObject({ cash: 0, change: 0, problem: null });
    expect(payPlan(0.3, [place("0.1"), place("0.2")], "", 2)).toMatchObject({ cash: 0, problem: null });
  });
  it("says what is wrong", () => {
    expect(payPlan(10, [place("11")], "", 2).problem).toContain("more than the total");
    expect(payPlan(10, [place("5", " ")], "", 2).problem).toContain("payment number");
    for (const bad of ["", "0", "-1", "x"]) expect(payPlan(10, [place(bad)], "", 2).problem, bad).toContain("how much");
    expect(payPlan(10, [place("1.005")], "", 2).problem).toContain("after the dot");
    expect(payPlan(10, [], "x", 2).problem).toContain("clear number");
    // Bug: a scan in the box for the cash finished the sale: "the customer gave 5,901,234,123,457".
    expect(payPlan(10, [], "5901234123457", 2).problem).toContain("barcode");
    expect(payPlan(10, [], "1000", 2).problem).toBeNull();
    expect(payPlan(90_000, [], "50,000,000", 0).problem).toBeNull(); // countries with very big numbers
  });
  it("ideas for round sums", () => {
    expect(cashIdeas(26.8)).toEqual([30, 40, 50, 100]);
    expect(cashIdeas(100).every((x) => x > 100)).toBe(true);
    expect(cashIdeas(0)).toEqual([]);
  });
});

it("finds a barcode that was scanned into the box for the number", () => {
  const p = product("Painex", { units: [{ name: "box", size: 10, price: 5, sell: true, barcode: "5901234123457" }] });
  const index = makeIndex([p]);
  expect(scannedIn(index, "5901234123457")).toEqual({ before: "", code: "5901234123457" });
  expect(scannedIn(index, "35901234123457")).toEqual({ before: "3", code: "5901234123457" });
  expect(scannedIn(index, "12345678")).toEqual({ before: "", code: "12345678" });
  for (const n of ["", "3", "100000"]) expect(scannedIn(index, n)).toBeNull();
});

describe("the receipt", () => {
  const data: ReceiptData = {
    number: "A-000123",
    at: "2026-12-29T09:30:00Z",
    worker: "Carl",
    pharmacy: "Demo & Sons",
    branch: { name: "Main Street", address: "12 Main Street", phone: "123" },
    lines: [{ name: "Painex <b>500", unitName: "strip", qty: 2, price: 11, gross: 22 }],
    subtotal: 22,
    discount: 2,
    tax: 2.61,
    taxName: "VAT",
    taxInside: true,
    total: 20,
    payments: [{ name: "Cash", amount: 20, given: 50, number: "" }],
  };
  const look: ReceiptLook = {
    money: { currency: "KES", decimals: 2 },
    timeZone: "Africa/Nairobi",
    calendar: "gregorian",
    taxNumber: "P-1",
    taxOn: true,
    receipt: { paper: 80, top: "Welcome", bottom: "Thank you\nCome again", showLogo: true, showWorker: true },
    logo: "",
  };
  const text = (h: string) =>
    h
      .replace(/<style>.*?<\/style>/s, "")
      .replace(/<[^>]+>/g, "|")
      .replace(/\|+/g, "|");
  it("shows everything, and typed text is never page code", () => {
    const h = receiptHtml(data, look);
    expect(h).toContain("Painex &lt;b&gt;500");
    expect(h).toContain("Demo &amp; Sons");
    const t = text(h);
    for (const x of ["A-000123", "12:30", "VAT number: P-1", "Carl", "Welcome", "20 KES", "Discount|-2", "Change|30"])
      expect(t, x).toContain(x);
    expect(h).toContain("Thank you<br>Come again");
  });
  it("58 mm paper, no tax, no worker, cancelled", () => {
    const h = receiptHtml(
      { ...data, tax: 0, discount: 0, mark: "CANCELLED" },
      { ...look, taxOn: false, receipt: { ...look.receipt, paper: 58, showWorker: false, bottom: "", top: "" } },
    );
    expect(h).toContain("width:48mm");
    expect(text(h)).toContain("CANCELLED");
    expect(text(h)).not.toMatch(/VAT|Carl|Discount/);
  });
});

it("the open sale after the browser was closed: the newest one, and never a finished sale again", () => {
  const line = (qty: number) => ({ key: "k", qty }) as unknown as Cart["lines"][number];
  const old: Cart = { ...emptyCart("a"), lines: [line(1)] };
  const newer: Cart = { ...emptyCart("a"), lines: [line(1), line(2)] };
  expect(newestCart(old, JSON.stringify(newer))).toEqual(newer); // the database was too slow
  expect(newestCart(undefined, JSON.stringify(newer))).toEqual(newer); // the first sale of this computer
  expect(newestCart(emptyCart("b"), JSON.stringify(newer))).toEqual(emptyCart("b")); // "a" is finished
  for (const bad of [null, "", "{", "7", '{"id":"a"}']) expect(newestCart(old, bad)).toEqual(old);
});
