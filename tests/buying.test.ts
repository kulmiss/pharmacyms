// Which money pays which bill, and what came of an order: the plain rules.
import { describe, expect, it } from "vitest";
import { shareMoney } from "@/modules/buying/debts";
import { shareOut } from "@/modules/buying/order-book";

describe("which money pays which bill", () => {
  const bill = (id: string, total: number, dueDate: string | null, at = "2026-12-01") => ({ id, total, dueDate, at });
  const bills = [bill("late", 300, "2026-12-10"), bill("next", 200, "2027-01-10"), bill("noday", 100, null)];
  const paid = (r: ReturnType<typeof shareMoney>) => ["late", "next", "noday"].map((id) => r.paid.get(id));
  it("money for one bill goes to that bill", () => {
    const r = shareMoney(bills, [{ amount: 150, deliveryId: "next" }]);
    expect(paid(r)).toEqual([0, 150, 0]);
    expect(r.left).toBe(0);
  });
  it("too much for one bill, or no bill: first the bill that must be paid first", () => {
    expect(paid(shareMoney(bills, [{ amount: 250, deliveryId: "next" }]))).toEqual([50, 200, 0]);
    expect(paid(shareMoney(bills, [{ amount: 450, deliveryId: null }]))).toEqual([300, 150, 0]);
    const all = shareMoney(bills, [{ amount: 650, deliveryId: null }]);
    expect(paid(all)).toEqual([300, 200, 100]);
    expect(all.left).toBe(50); // the supplier owes us
  });
  it("small numbers add up", () => {
    const r = shareMoney(
      [bill("late", 0.3, null)],
      [0.1, 0.1, 0.1].map((amount) => ({ amount, deliveryId: "late" })),
    );
    expect(r.paid.get("late")).toBe(0.3);
    expect(r.left).toBe(0);
  });
  it("money for a bill that is gone goes to the others", () => {
    expect(paid(shareMoney(bills, [{ amount: 10, deliveryId: "gone" }]))).toEqual([10, 0, 0]);
  });
});

describe("what came of an order", () => {
  const line = (id: string, productId: string, unitSize: number, qty: number, gotBase = 0) => ({
    id,
    productId,
    unitSize,
    qty,
    gotBase,
  });
  it("a part, then the rest", () => {
    const lines = [line("a", "p", 100, 10), line("b", "q", 1, 5)];
    const one = shareOut(lines, [{ productId: "p", qty: 400 }]);
    expect([one.got.get("a"), one.got.get("b"), one.done]).toEqual([400, 0, false]);
    const two = shareOut(
      [line("a", "p", 100, 10, 400), line("b", "q", 1, 5)],
      [
        { productId: "p", qty: 600 },
        { productId: "q", qty: 5 },
      ],
    );
    expect(two.done).toBe(true);
  });
  it("one product in boxes and strips; more came; something that nobody ordered", () => {
    const lines = [line("strip", "p", 10, 5), line("box", "p", 100, 2)];
    const r = shareOut(lines, [
      { productId: "p", qty: 230 },
      { productId: "x", qty: 9 },
    ]);
    expect([r.got.get("box"), r.got.get("strip"), r.done]).toEqual([200, 30, false]);
    const more = shareOut(lines, [{ productId: "p", qty: 300 }]);
    expect([more.got.get("box"), more.got.get("strip"), more.done]).toEqual([200, 100, true]);
  });
});
