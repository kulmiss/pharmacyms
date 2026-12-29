// The Watchdog page shows names in easy words, never a short key like "shift_diff".
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { extraJobs } from "@/modules/jobs-extra";
import { JOB_NAMES, WATCHDOG_ALERTS } from "@/modules/watchdog/names";

it("every job has a name", () => {
  expect(
    extraJobs()
      .map((j) => j.name)
      .filter((n) => !JOB_NAMES[n]),
  ).toEqual([]);
});

it("everything that is told to the owner has a name on the Watchdog page", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  const kinds = files.flatMap((f) =>
    [...readFileSync(join("src", f), "utf8").matchAll(/tellOwner\(\{\s*type: "([a-z_]+)"/g)].map((m) => m[1]),
  );
  expect(kinds.length).toBeGreaterThan(3);
  expect(kinds.filter((k) => !WATCHDOG_ALERTS[k])).toEqual([]);
});
