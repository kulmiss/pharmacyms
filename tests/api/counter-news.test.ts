// What a counter computer asks: "what is new since ...?" It must never miss a change.
import { expect, it } from "vitest";
import { testDb } from "./db";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/pharmacyms_test";
const { nextSince } = await import("@/modules/sales/catalog");

// Bug: an Excel import that took longer than 1 minute gave its new prices a time that the counters had asked already.
// They sold at the old prices until the next full load.
it("the next question of a counter starts before the oldest work that is still being saved", async () => {
  const p = await testDb.product.findFirstOrThrow();
  await testDb.$transaction(
    async (tx) => {
      const { updatedAt } = await tx.product.update({ where: { id: p.id }, data: { lowStock: p.lowStock } });
      await new Promise((r) => setTimeout(r, 1500));
      // No looking back here: only the open work counts.
      expect((await nextSince(0)).getTime()).toBeLessThanOrEqual(updatedAt.getTime());
    },
    { timeout: 10_000 },
  );
  const quiet = Date.now() - (await nextSince(0)).getTime();
  expect(quiet).toBeLessThan(1400);
});
