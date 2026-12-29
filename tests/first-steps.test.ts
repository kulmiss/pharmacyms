import { expect, it } from "vitest";
import { stepsOf } from "@/modules/dashboard/first-steps";

it("the first steps of a new pharmacy: what is there gets a tick, settings and the test sale never by itself", () => {
  const ticks = (d: Parameters<typeof stepsOf>[0]) =>
    stepsOf(d)
      .filter((s) => s.done)
      .map((s) => s.key);
  expect(ticks({ products: false, stock: false, workers: false })).toEqual([]);
  expect(ticks({ products: true, stock: true, workers: true })).toEqual(["products", "stock", "workers"]);
});
