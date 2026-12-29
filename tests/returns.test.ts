// The money of a return: never more than the customer paid, and all parts together are exactly the whole.
import { describe, expect, it } from "vitest";
import { moneyBack, partOf, type Paid } from "@/lib/sale";

describe("partOf", () => {
  it("a strip of 11.00, brought back pill by pill, gives exactly 11.00", () => {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += partOf(11, 10, i, 1, 2);
    expect(Math.round(sum * 100)).toBe(1100);
  });
  it("small parts of odd money, in all kinds of money", () => {
    for (const decimals of [0, 2, 3])
      for (const [whole, base] of [
        [100, 3],
        [7, 9],
        [0.05, 7],
      ]) {
        const unit = 10 ** decimals;
        const w = Math.round(whole * unit) / unit;
        let sum = 0;
        for (let i = 0; i < base; i++) {
          const p = partOf(w, base, i, 1, decimals);
          expect(p).toBeGreaterThanOrEqual(0);
          sum += Math.round(p * unit);
        }
        expect(sum).toBe(Math.round(w * unit));
      }
  });
});

describe("how the money goes back", () => {
  const cash = (amount: number): Paid => ({ kind: "CASH", placeId: "", name: "Cash", amount });
  const mm = (amount: number, placeId = "m1"): Paid => ({ kind: "MOBILE", placeId, name: placeId, amount });
  it("the same way as it came", () => {
    expect(moneyBack([cash(50), mm(150)], [], 200, false, 2)).toEqual([cash(50), mm(150)]);
    expect(moneyBack([cash(50), mm(150)], [], 60, false, 2)).toEqual([cash(50), mm(10)]);
    expect(moneyBack([cash(50), mm(150)], [cash(50), mm(10)], 40, false, 2)).toEqual([mm(40)]);
  });
  it("two payments of the same service are one", () => {
    expect(moneyBack([mm(10), mm(20)], [], 25, false, 2)).toEqual([mm(25)]);
    expect(moneyBack([mm(10), mm(20)], [mm(25)], 5, false, 2)).toEqual([mm(5)]);
  });
  it("all in cash, and later the rest: never more than the total", () => {
    expect(moneyBack([mm(30)], [], 10, true, 2)).toEqual([cash(10)]);
    expect(moneyBack([mm(30)], [cash(10)], 20, false, 2)).toEqual([mm(20)]);
    expect(moneyBack([cash(10), mm(30)], [cash(20)], 20, false, 2)).toEqual([mm(20)]);
    expect(moneyBack([], [], 0, false, 2)).toEqual([]);
  });
});
