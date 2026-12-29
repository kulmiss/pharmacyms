// docker/restore.sh puts a backup back. A broken file must never cost the data that is still there.
import { expect, it } from "vitest";
import { spawnSync } from "child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

/** Runs the real script with a fake database that writes down every command. */
function restore(file: "good" | "broken") {
  const d = mkdtempSync(join(tmpdir(), "restore-"));
  mkdirSync(join(d, "bin"));
  const tool = (name: string, text: string) => {
    writeFileSync(join(d, "bin", name), `#!/bin/sh\necho "${name} $*" >> "${d}/log"\n${text}\n`);
    chmodSync(join(d, "bin", name), 0o755);
  };
  tool("psql", "exit 0");
  // A file that was cut off still has a good list at its start. Only the real work finds the mistake.
  tool("pg_restore", `[ "$1" = "--list" ] || ${file === "good" ? "exit 0" : "exit 1"}`);
  writeFileSync(join(d, "pharmacyms_2026-12-16_0300.dump"), "x");
  const run = spawnSync("sh", ["docker/restore.sh", "pharmacyms_2026-12-16_0300.dump"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${join(d, "bin")}:${process.env.PATH}`, BACKUP_DIR: d, TARGET_DB: "" },
  });
  return { code: run.status, text: run.stdout, log: readFileSync(join(d, "log"), "utf8") };
}

it("a good file takes the place of the old database, after everything is in", () => {
  const { code, log } = restore("good");
  expect(code).toBe(0);
  expect(log.indexOf("pg_restore -h")).toBeLessThan(log.indexOf('DROP DATABASE IF EXISTS "pharmacyms"'));
  expect(log).toContain('ALTER DATABASE "pharmacyms_coming_back" RENAME TO "pharmacyms"');
});

it("a broken file: the old database stays", () => {
  const { code, text, log } = restore("broken");
  expect(code).toBe(1);
  expect(text).toContain("was not changed");
  expect(log).not.toContain('DROP DATABASE IF EXISTS "pharmacyms"');
});
