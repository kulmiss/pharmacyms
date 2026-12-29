// Batches, expiry dates and what to buy: the plain rules.
import { describe, expect, it } from "vitest";
import { daysLeft, expiryState, expiryText, isExpired, readExpiry, sellOrder, takeFrom } from "@/lib/batches";
import { formatStock } from "@/lib/units";
import { toBuy } from "@/modules/stock/lists";
import { readQty, toQtyText } from "@/modules/stock/ui/qty";

const units = [
  { name: "box", size: 100 },
  { name: "strip", size: 10 },
  { name: "pill", size: 1 },
];
const TODAY = "2026-12-29";

describe("expiry dates", () => {
  it("reads what is on the box", () => {
    for (const t of ["03/2027", "3/27", "0327", "2027-03", "03 2027", "03-27", "31/03/2027", "2027-03-31"])
      expect(readExpiry(t), t).toBe("2027-03-31");
    expect(readExpiry("02/2028")).toBe("2028-02-29"); // leap year
    expect(readExpiry("02/2027")).toBe("2027-02-28");
    expect(readExpiry("12/2027")).toBe("2027-12-31");
    expect(readExpiry("05/03/2027")).toBe("2027-03-05");
    expect(readExpiry("05/03/2027", "mdy")).toBe("2027-05-03");
    expect(readExpiry("  ")).toBeNull();
    for (const t of ["13/2027", "0/2027", "31/02/2027", "abc", "2027", "1/2/3/4", "03/1999"])
      expect(readExpiry(t), t).toBe("wrong");
  });
  it("the expiry day is the last good day", () => {
    expect(isExpired(TODAY, TODAY)).toBe(false);
    expect(isExpired("2026-12-28", TODAY)).toBe(true);
    expect(isExpired(null, TODAY)).toBe(false);
    expect(daysLeft(TODAY, TODAY)).toBe(0);
    expect(daysLeft("2027-01-01", TODAY)).toBe(3);
    expect(expiryText("2026-12-28", TODAY)).toMatch(/^Expired/);
    expect(expiryText("2026-12-30", TODAY)).toMatch(/1 day left/);
    expect(expiryState("2027-03-29", TODAY, [30, 60, 90])).toBe("soon"); // 90 days
    expect(expiryState("2027-03-30", TODAY, [30, 60, 90])).toBe("ok");
    expect(expiryState("2026-12-28", TODAY, [30, 60, 90])).toBe("expired");
    expect(expiryState(null, TODAY, [30])).toBe("none");
  });
});

describe("which batch first", () => {
  const b = (id: string, expiry: string | null, qty: number) => ({ id, expiry, qty });
  const all = [
    b("late", "2028-01-31", 300),
    b("old", "2026-11-30", 50),
    b("none", null, 5),
    b("soon", "2027-01-31", 45),
  ];
  const ids = (r: ReturnType<typeof takeFrom>) => r.parts.map((p) => `${p.batch.id} ${p.qty}`);
  it("first what expires first; no date after that; expired last", () => {
    expect(sellOrder(all, TODAY).map((x) => x.id)).toEqual(["soon", "late", "none", "old"]);
  });
  it("one sale can use two batches", () => {
    expect(ids(takeFrom(all, 60, TODAY))).toEqual(["soon 45", "late 15"]);
    expect(takeFrom(all, 45, TODAY).missing).toBe(0);
    expect(ids(takeFrom(all, 10, TODAY, "late"))).toEqual(["late 10"]);
    expect(takeFrom(all, 401, TODAY)).toMatchObject({ missing: 1 });
    expect(takeFrom([b("minus", null, -4)], 1, TODAY)).toMatchObject({ parts: [], missing: 1 });
  });
});

describe("numbers for box, strip and pill", () => {
  it("3 boxes, 4 strips, 5 pills = 345 pills", () => {
    expect(readQty({ 100: "3", 10: "4", 1: "5" }, units)).toBe(345);
    expect(toQtyText(345, units)).toEqual({ 100: "3", 10: "4", 1: "5" });
    expect(formatStock(345, units)).toBe("3 boxes, 4 strips, 5 pills");
    expect(readQty({ 10: "0" }, units)).toBe(0);
    expect(readQty({ 10: " " }, units)).toBeNull();
    expect(readQty({ 10: "1.5" }, units)).toBeNaN();
    expect(readQty({ 10: "-1" }, units)).toBeNaN();
  });
});

describe("what to buy", () => {
  it("enough for 30 days and the lowest stock, minus what is here and on the way", () => {
    // 10 pills a day, 60 here, lowest stock 100: buy 300 + 100 - 60 = 340.
    expect(toBuy({ stock: 60, low: 100, soldPerDay: 10, coming: 0 })).toBe(340);
    expect(toBuy({ stock: 60, low: 100, soldPerDay: 10, coming: 200 })).toBe(0);
    expect(toBuy({ stock: 500, low: 100, soldPerDay: 10, coming: 0 })).toBe(0);
    expect(toBuy({ stock: 60, low: 0, soldPerDay: 10, coming: 0 })).toBe(240); // gone in 6 days
    expect(toBuy({ stock: -5, low: 20, soldPerDay: 0, coming: 0 })).toBe(20);
    expect(toBuy({ stock: 0, low: 0, soldPerDay: 0, coming: 0 })).toBe(0);
  });
});
