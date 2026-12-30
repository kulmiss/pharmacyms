// Counting in box, strip and pill, and the money of a sale. These are the examples that the owner saw in the plan.
import { describe, expect, it } from "vitest";
import { currencyDecimals, formatMoney, roundTo } from "@/lib/money";
import { fromTaxBoxes } from "@/modules/settings/ui/tax-form";
import { taxOfLine, taxPercentFor } from "@/lib/tax";
import { formatStock, inUnitsOfNow, splitUnits, unitCount, unitsProblem, unitsThen } from "@/lib/units";

const PILLS = [
  { name: "strip", size: 10 },
  { name: "box", size: 100 },
  { name: "pill", size: 1 },
];

describe("box, strip, pill", () => {
  it("the maker changes the box from 100 to 50: old sales and orders stay right", () => {
    const now = [
      { name: "box", size: 50 },
      { name: "strip", size: 10 },
      { name: "pill", size: 1 },
    ];
    // One "box" only, the one of that day. 150 pills are 1 box and 5 strips, not "1 box, 1 box".
    expect(formatStock(150, unitsThen({ name: "Box", size: 100 }, now))).toBe("1 Box, 5 strips");
    expect(unitsThen({ name: "pill", size: 1 }, now)).toEqual([{ name: "pill", size: 1 }]);
    expect(inUnitsOfNow(300, 100, now)).toEqual({ size: 50, qty: 6 }); // 3 old boxes
    expect(inUnitsOfNow(320, 100, now)).toEqual({ size: 10, qty: 32 });
    expect(inUnitsOfNow(100, 50, now)).toEqual({ size: 50, qty: 2 }); // nothing changed
    expect(inUnitsOfNow(75, 50, now)).toEqual({ size: 1, qty: 75 });
    expect(inUnitsOfNow(300, 100, [{ name: "pill", size: 1 }])).toEqual({ size: 1, qty: 300 });
  });
  it("shows the stock in words", () => {
    expect(formatStock(345, PILLS)).toBe("3 boxes, 4 strips, 5 pills");
    expect(formatStock(345 - 24, PILLS)).toBe("3 boxes, 2 strips, 1 pill");
    expect(formatStock(300, PILLS)).toBe("3 boxes");
    expect(formatStock(0, PILLS)).toBe("0 pills");
    expect(formatStock(-24, PILLS)).toBe("minus 2 strips, 4 pills");
    expect(formatStock(5, [{ name: "bottle", size: 1 }])).toBe("5 bottles");
  });
  it("the parts always make the same number again", () => {
    for (let n = 0; n < 1000; n++) expect(splitUnits(n, PILLS).reduce((sum, p) => sum + p.n * p.unit.size, 0)).toBe(n);
  });
  it("writes one and many", () => {
    expect(
      ["box", "Box", "strip", "brush", "patch", "baby", "tray", "pills", "ml", "PCS"].map((n) => unitCount(2, n)),
    ).toEqual([
      "2 boxes",
      "2 Boxes",
      "2 strips",
      "2 brushes",
      "2 patches",
      "2 babies",
      "2 trays",
      "2 pills",
      "2 ml",
      "2 PCS",
    ]);
    expect(unitCount(1, "box")).toBe("1 box");
  });
  it("finds units that are not possible", () => {
    expect(unitsProblem(PILLS)).toBeNull();
    expect(unitsProblem([{ name: "piece", size: 1 }])).toBeNull();
    expect(unitsProblem([])).toContain("at least one");
    expect(unitsProblem([{ name: "box", size: 10 }])).toContain("smallest");
    expect(unitsProblem([...PILLS, { name: "Pill", size: 5 }])).toContain("same name");
    expect(unitsProblem([...PILLS, { name: "sheet", size: 10 }])).toContain("same number");
    expect(unitsProblem([...PILLS, { name: "sheet", size: 25 }])).toContain("whole number of");
    expect(unitsProblem([{ name: "pill", size: 1.5 }])).toContain("whole number");
  });
});

describe("the money of the example sale: 2 strips and 4 pills", () => {
  const price = 2 * 11 + 4 * 1.2;
  const cost = roundTo((60 / 100) * 24, 2);
  it("is 26.80, and costs 14.40", () => {
    expect(roundTo(price, 2)).toBe(26.8);
    expect(cost).toBe(14.4);
  });
  it("tax inside: 3.50 is tax, the customer pays 26.80, the profit is 8.90", () => {
    const t = taxOfLine(price, 15, true, 2);
    expect(t).toEqual({ net: 23.3, tax: 3.5, total: 26.8 });
    expect(roundTo(t.net - cost, 2)).toBe(8.9);
  });
  it("tax added: 4.02 is tax, the customer pays 30.82, the profit is 12.40", () => {
    const t = taxOfLine(price, 15, false, 2);
    expect(t).toEqual({ net: 26.8, tax: 4.02, total: 30.82 });
    expect(roundTo(t.net - cost, 2)).toBe(12.4);
  });
  it("tax off, or a product with no tax", () => {
    expect(taxOfLine(price, 0, true, 2)).toEqual({ net: 26.8, tax: 0, total: 26.8 });
    expect(taxPercentFor({ on: false, percent: 15 }, 5)).toBe(0);
    expect(taxPercentFor({ on: true, percent: 15 }, null)).toBe(15);
    expect(taxPercentFor({ on: true, percent: 15 }, 0)).toBe(0);
  });
});

describe("other kinds of money", () => {
  it("knows how many numbers are after the dot", () => {
    expect(["KES", "UGX", "KWD", "USD", "nope"].map(currencyDecimals)).toEqual([2, 0, 3, 2, 2]);
  });
  it("rounds and shows them", () => {
    expect(formatMoney(1250.5, { currency: "KES", decimals: 2 })).toBe("1,250.50 KES");
    expect(formatMoney(1250.5, { currency: "UGX", decimals: 0 })).toBe("1,251 UGX");
    expect(formatMoney(1.0005, { currency: "KWD", decimals: 3 })).toBe("1.001 KWD");
    expect(taxOfLine(1000, 18, true, 0)).toEqual({ net: 847, tax: 153, total: 1000 });
  });
  it("net and tax always make the total", () => {
    for (const d of [0, 2, 3])
      for (const inside of [true, false])
        for (let i = 1; i < 400; i++) {
          const t = taxOfLine(i * 1.37, 16, inside, d);
          expect(roundTo(t.net + t.tax, d)).toBe(t.total);
        }
  });
});

// Bug: a wrong text in the percent box stopped the saving, also after the tax was turned off and the box was gone.
it("a pharmacy without tax can always save", () => {
  const f = { on: false, name: "VAT", percent: "abc", number: "", inside: true };
  expect(fromTaxBoxes(f).percent).toBe(0);
  expect(fromTaxBoxes({ ...f, percent: "15" }).percent).toBe(15); // kept for later
  expect(fromTaxBoxes({ ...f, on: true, percent: "7,5" }).percent).toBe(7.5);
  expect(fromTaxBoxes({ ...f, on: true, percent: "" }).percent).toBeNull();
});
