// Selling without internet: the locks, the PIN, who may start, and when the computer must stop.
import { describe, expect, it } from "vitest";
import { lockKey, makePinCheck, openBox, pinMark, sealBox } from "@/modules/sales/box";
import { offlineStop, peopleNow, type Start } from "@/modules/sell/engine";
import { pinFits, seal } from "@/modules/sell/seal";

describe("the locks", () => {
  it("what the computer locks, only the server opens", async () => {
    const box = await seal({ pin: "2580", what: "é ß 你好" }, lockKey());
    expect(box).not.toContain("2580");
    expect(openBox(box)).toEqual({ pin: "2580", what: "é ß 你好" });
    expect(openBox(sealBox([1, 2]))).toEqual([1, 2]);
  });
  it("a changed or strange file is refused", async () => {
    const b = Buffer.from(await seal({ a: 1 }, lockKey()), "base64");
    b[b.length - 20] ^= 1;
    expect(openBox(b.toString("base64"))).toBeNull();
    for (const x of ["", "hello", "A".repeat(500)]) expect(openBox(x)).toBeNull();
  });
  it("a big file works", async () => {
    const events = Array.from({ length: 5000 }, (_, i) => ({ i, text: "x".repeat(300) }));
    expect(openBox<unknown[]>(await seal(events, lockKey()))).toHaveLength(5000);
  });
  it("checks a PIN", async () => {
    const c = await makePinCheck("4826");
    expect(await pinFits("4826", c)).toBe(true);
    expect(await pinFits("4827", c)).toBe(false);
  });
});

const worker = (id: string, more = {}) => ({ id, name: id, pinCheck: null, hasPin: false, ...more }) as Start["worker"];

it("the computer forgets workers who left, and old PINs", async () => {
  const [a, b] = [await makePinCheck("4826"), await makePinCheck("7391")];
  const old = {
    ann: worker("ann", { pinCheck: a, hasPin: true }),
    ben: worker("ben", { pinCheck: a, hasPin: true }),
    left: worker("left", { hasPin: true }),
  };
  const now = peopleNow(old, {
    worker: worker("me"),
    people: [
      { id: "ann", mark: pinMark(a) },
      { id: "ben", mark: pinMark(b) },
      { id: "me", mark: "" },
      { id: "never-here", mark: "" },
    ],
  });
  expect(Object.keys(now).sort()).toEqual(["ann", "ben", "me"]);
  expect(now.ann.pinCheck).toBe(a);
  expect(now.ben).toMatchObject({ pinCheck: null, hasPin: false });
});

describe("when the computer must stop selling", () => {
  const lastSync = "2026-12-29T10:00:00.000Z";
  const at = (iso: string, set = {}, online = false) =>
    offlineStop(
      {
        online,
        lastSync,
        waiting: [],
        start: { settings: { offline: true, offlineDays: 7, ...set } } as Start,
      },
      new Date(iso),
    );
  it("7 days are fine, more is not", () => {
    expect(at("2027-01-05T09:59:00Z")).toBeNull();
    expect(at("2027-01-05T10:01:00Z")).toContain("more than 7 days");
    expect(at("2026-12-30T10:01:00Z", { offlineDays: 1 })).toContain("more than 1 day.");
  });
  it("a clock that went back", () => {
    expect(at("2010-01-01T00:00:00Z")).toContain("clock");
    expect(at("2026-12-29T09:55:00Z")).toBeNull();
  });
  it("the switch is off", () => expect(at(lastSync, { offline: false })).toContain("does not sell without internet"));
});
