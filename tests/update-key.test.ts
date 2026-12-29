// "bash update-helper.sh key": the key that lets a server read a private GitHub project. GitHub itself is played here.
import { beforeEach, expect, it } from "vitest";
import { execFileSync, spawnSync } from "child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let d: string;
const CLEAN = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_COUNT: "0" };
const git = (...a: string[]) =>
  execFileSync("git", a, { cwd: d, encoding: "utf8", env: { ...process.env, ...CLEAN } }).trim();
const tool = (name: string, text: string) => {
  writeFileSync(join(d, "bin", name), `#!/bin/sh\n${text}\n`);
  chmodSync(join(d, "bin", name), 0o755);
};
const key = () => {
  const run = spawnSync("bash", ["update-helper.sh", "key"], {
    cwd: d,
    encoding: "utf8",
    // The git settings of this computer must not change the address of GitHub.
    env: { ...process.env, ...CLEAN, PATH: `${join(d, "bin")}:${process.env.PATH}` },
  });
  return { code: run.status, text: run.stdout };
};
beforeEach(() => {
  d = mkdtempSync(join(tmpdir(), "update-key-"));
  mkdirSync(join(d, "bin"));
  copyFileSync("update-helper.sh", join(d, "update-helper.sh"));
  tool(
    "ssh-keygen",
    'while [ "$1" != -f ]; do shift; done; echo secret > "$2"; echo "ssh-ed25519 PUBLIC$$" > "$2.pub"',
  );
  tool("ssh", "exit 255"); // GitHub does not know the key yet
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/some-one/pharmacyms.git");
});

it("GitHub does not know the key: it shows the steps, and updates go on the old way", () => {
  const { code, text } = key();
  expect(code).toBe(1);
  expect(text).toContain("https://github.com/some-one/pharmacyms/settings/keys/new");
  expect(text).toContain("ssh-ed25519 PUBLIC");
  expect(text).not.toContain("secret");
  expect(git("remote", "get-url", "origin")).toBe("https://github.com/some-one/pharmacyms.git");
  const first = readFileSync(join(d, "control/own/github-key.pub"), "utf8");
  key(); // a second time: the same key, else the one on GitHub would be wrong
  expect(readFileSync(join(d, "control/own/github-key.pub"), "utf8")).toBe(first);
});

it("GitHub knows the key: from now on this server uses it", () => {
  // An empty but good answer of GitHub, in the words of git.
  const real = mkdtempSync(join(tmpdir(), "update-key-hub-"));
  execFileSync("git", ["init", "-q", "--bare", real]);
  tool("ssh", `exec git upload-pack "${real}"`);
  expect(key()).toMatchObject({ code: 0 });
  expect(git("remote", "get-url", "origin")).toBe("git@github.com:some-one/pharmacyms.git");
  expect(git("config", "core.sshCommand")).toContain("control/own/github-key");
  expect(key().code).toBe(0); // again, now with the new address
});

it("a folder that does not come from GitHub needs no key", () => {
  git("remote", "set-url", "origin", "/some/folder");
  expect(key().code).toBe(1);
  expect(existsSync(join(d, "control/own/github-key"))).toBe(false);
});
