import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { changedLines } from "../src/lib/activity-values";
import { ACTION, ACTION_GROUPS, activityText } from "../src/lib/activity-names";
import { fromBoxes } from "../src/modules/settings/ui/country-form";
import { formatDayKey } from "../src/lib/dates";

describe("easy words (UI and UX fixes, second round)", () => {
  it("days and months", () => {
    expect(formatDayKey("2026-12-24")).toBe("24 Dec 2026");
    expect(formatDayKey("2026-12")).toBe("Dec 2026");
    expect(formatDayKey("2026-12-24", "ethiopian")).toBe("15 Tahsas 2019");
    expect(formatDayKey("A-000123")).toBe("A-000123");
    expect(activityText("Saved counted money for Main Street, 2026-12-24", (d) => formatDayKey(d))).toBe(
      "Saved counted money for Main Street, 24 Dec 2026",
    );
  });
  // Backups, updates, bills and PINs could not be picked, and "Prices" never found anything.
  it("activity log: each action has a filter, and each filter finds something", () => {
    const starts = ACTION_GROUPS.map(([start]) => start).filter(Boolean);
    const codes = Object.keys(ACTION);
    expect(codes.filter((c) => !starts.some((s) => c.startsWith(s)))).toEqual([]);
    expect(starts.filter((s) => !codes.some((c) => c.startsWith(s)))).toEqual([]);
  });
  it("activity values: only what changed, no computer words", () => {
    const old = {
      id: "cmy1",
      name: "Big box",
      maxDiscount: 20,
      active: true,
      kind: "MOBILE",
      createdAt: "2026-12-24T10:48:28.199Z",
    };
    expect(changedLines(old, { name: "Big box", maxDiscount: 30, active: false, kind: "MOBILE" })).toEqual([
      { name: "Biggest discount (percent)", before: "20", after: "30" },
      { name: "In use", before: "Yes", after: "No" },
    ]);
    expect(changedLines(null, { branchId: "x", batchNumber: "B 303", note: "" })).toEqual([
      { name: "Batch number", before: null, after: "B 303" },
      { name: "Note", before: null, after: "Empty" },
    ]);
    expect(changedLines(["a"], ["a", "b"])).toEqual([{ name: "Value", before: "a", after: "a, b" }]);
    expect(changedLines(null, null)).toEqual([]);
  });
});

// Bug: "Please wait 1 minutes.", "1 lines are not counted."
it("no text says a number with a word for many, when the number can be 1", () => {
  const found = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) =>
      readFileSync(`src/${f}`, "utf8")
        .split("\n")
        .filter((l) => /\$?\{(left|wait|count|Math\.ceil\(.*?60_000\))\} (minutes|seconds|lines|products)\b/.test(l))
        .map((l) => `${f}: ${l.trim()}`),
    );
  expect(found).toEqual([]);
});

// Bug: the mouse wheel changes a box of this kind, and a wrong text in it arrives as "empty".
it("boxes for numbers are inputMode, not type=number", () => {
  const found = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
    (f) => f.endsWith(".tsx") && readFileSync(`src/${f}`, "utf8").includes('type="number"'),
  );
  expect(found).toEqual([]);
  const boxes = { country: "KE", currency: "KES", decimals: "2", timeZone: "UTC", phoneCode: "+254" };
  expect(fromBoxes({ ...boxes, phoneLength: "9", phoneLengthMax: "" }).phoneLengthMax).toBe(null);
  expect(fromBoxes({ ...boxes, phoneLength: "9", phoneLengthMax: "1o" }).phoneLengthMax).toBe("1o"); // the server says no
});
