// The money of a whole sale, and small rules of the counter.
import { describe, expect, it } from "vitest";
import { inLimit, percentOff, saleMoney, shareMoney } from "@/lib/sale";
import { nextLetter, pinProblem, receiptNumber } from "@/modules/sales/rules";

const line = (price: number, qty: number, taxPercent = 0) => ({ price, qty, taxPercent });

describe("the money of a sale", () => {
  it("the example of the plan: 2 strips and 4 pills", () => {
    const lines = [line(11, 2), line(1.2, 4)];
    expect(saleMoney(lines, 0, true, 2)).toMatchObject({ subtotal: 26.8, tax: 0, total: 26.8 });
    // 15% inside the price: 22 has 2.87, 4.80 has 0.63. The customer pays the same.
    const taxed = [line(11, 2, 15), line(1.2, 4, 15)];
    expect(saleMoney(taxed, 0, true, 2)).toMatchObject({ tax: 3.5, total: 26.8 });
    // 15% on top: 3.30 + 0.72
    expect(saleMoney(taxed, 0, false, 2)).toMatchObject({ tax: 4.02, total: 30.82 });
  });
  it("a discount: each line gets its part, and nothing gets lost", () => {
    const m = saleMoney([line(10, 1), line(10, 1), line(10, 1)], 10, true, 2);
    expect(m.lines.map((l) => l.discount)).toEqual([3.33, 3.34, 3.33]);
    expect(m.total).toBe(20);
    expect(saleMoney([line(5, 1)], 99, true, 2)).toMatchObject({ discount: 5, total: 0 });
  });
  it("tax comes after the discount", () => {
    expect(saleMoney([line(100, 1, 15)], 10, false, 2)).toMatchObject({ discount: 10, tax: 13.5, total: 103.5 });
  });
  it("money with 0 and with 3 numbers after the dot", () => {
    expect(saleMoney([line(1500, 3, 18)], 100, false, 0)).toMatchObject({ subtotal: 4500, tax: 792, total: 5192 });
    expect(saleMoney([line(0.125, 3, 5)], 0, false, 3)).toMatchObject({ subtotal: 0.375, tax: 0.019, total: 0.394 });
  });
  it("many random sales: the lines together are always the sale", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 3000; i++) {
      const d = [0, 2, 3][rnd(3)];
      const f = 10 ** d;
      const lines = Array.from({ length: 1 + rnd(8) }, () => line(rnd(5000 * f) / f, 1 + rnd(20), [0, 5, 15][rnd(3)]));
      const sub = saleMoney(lines, 0, true, d).subtotal;
      const inside = !!rnd(2);
      const m = saleMoney(lines, percentOff(sub, rnd(101), d), inside, d);
      const sum = (k: "gross" | "discount" | "tax" | "total") =>
        Math.round(m.lines.reduce((n, l) => n + l[k], 0) * f) / f;
      expect(sum("gross")).toBeCloseTo(m.subtotal, 6);
      expect(sum("discount")).toBeCloseTo(m.discount, 6);
      expect(sum("tax")).toBeCloseTo(m.tax, 6);
      expect(sum("total")).toBeCloseTo(m.total, 6);
      expect(m.total).toBeCloseTo(m.subtotal - m.discount + (inside ? 0 : m.tax), 6);
      for (const l of m.lines) expect(l.discount).toBeLessThanOrEqual(l.gross);
    }
  });
  it("shares money over lines of 0 too", () => {
    expect(shareMoney(5, [0, 10, 0], 2)).toEqual([0, 5, 0]);
    expect(shareMoney(0, [0, 0], 2)).toEqual([0, 0]);
  });
  it("the discount limit of a role", () => {
    expect(inLimit(26.8, 1.34, 5, 2)).toBe(true); // 5% of 26.80 = 1.34
    expect(inLimit(26.8, 1.35, 5, 2)).toBe(false);
    expect(inLimit(26.8, 0, 0, 2)).toBe(true);
    expect(inLimit(26.8, 0.01, 0, 2)).toBe(false);
    expect(inLimit(0.33, 0.02, 5, 2)).toBe(true); // rounding
  });
});

describe("computers and PINs", () => {
  it("gives letters in order", () => {
    expect(["", "A", "Y", "Z", "AZ", "ZZ"].map((l) => nextLetter(l || null))).toEqual([
      "A",
      "B",
      "Z",
      "AA",
      "BA",
      "AAA",
    ]);
    expect(receiptNumber("A", 123)).toBe("A-000123");
  });
  it("does not take easy PINs", () => {
    for (const p of ["123", "1234", "0000", "4321", "7890", "abcd", "123456789"]) expect(pinProblem(p), p).toBeTruthy();
    for (const p of ["1357", "2580", "90210"]) expect(pinProblem(p), p).toBeNull();
  });
});
