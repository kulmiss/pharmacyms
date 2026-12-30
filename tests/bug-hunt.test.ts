import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { typedNumber } from "../src/lib/money";
import { cleanPhone } from "../src/lib/phone";
import { readExpiry } from "../src/lib/batches";
import { latinDigits } from "../src/lib/digits";

describe("numbers that people type", () => {
  it.each([
    ["", null],
    ["  ", null],
    [null, null],
    ["1,000", 1000],
    ["1,234,567.50", 1234567.5],
    ["12,5", 12.5],
    ["0,500", 0.5],
    ["12.5", 12.5],
    [".5", 0.5],
    ["1 000", 1000],
    ["-50", -50],
    [7, 7],
  ])("%j is %j", (typed, n) => expect(typedNumber(typed)).toBe(n));
  it.each(["abc", "1,00,0", "12.5.1", "5kg", "1.000,50", ","])("%j is not a clear number", (t) =>
    expect(typedNumber(t)).toBeNaN(),
  );
  // Bug: in Indonesia, Turkey or Germany a thousand is typed like 1.000. It was saved as 1.
  it.each(["1.000", "12.500", "150.000", "-1.000"])("%j can be a thousand: not clear", (t) =>
    expect(typedNumber(t)).toBeNaN(),
  );
  // Bug: a phone in Arabic or Hindi types its own numbers, and no price or payment could be typed.
  it.each([
    ["٥٠", 50],
    ["١٬٢٥٠٫٥", 1250.5],
    ["۱۲۵", 125],
    ["५०", 50],
    ["1,00,000", 100000],
    ["12,34,567.50", 1234567.5],
  ])("%j is %j", (typed, n) => expect(typedNumber(typed)).toBe(n));
  it("other numbers in a phone and in an expiry date", () => {
    expect(cleanPhone("٠٧٠٠ ١١١")).toBe("0700111");
    expect(readExpiry("٠٣/٢٠٢٧")).toBe("2027-03-31");
    expect(latinDigits("Äpfel ٣")).toBe("Äpfel 3");
  });
  // Bug: 1,500 in Tunisia is one and a half dinar. It was saved as 1500.
  it("money with 3 numbers after the dot: 1,500 is not clear", () => {
    expect(typedNumber("1,500", 3)).toBeNaN();
    expect(typedNumber("1,500.000", 3)).toBe(1500);
    expect(typedNumber("0,500", 3)).toBe(0.5);
    expect(typedNumber("1500", 3)).toBe(1500);
  });
  it("money with 3 numbers after the dot: 1.500 is one and a half", () => {
    expect(typedNumber("1.500", 3)).toBe(1.5);
    expect(typedNumber("0.500")).toBe(0.5);
    expect(typedNumber("1.125")).toBe(1.125); // a buying price of one pill
    expect(typedNumber("1000.000")).toBe(1000);
  });
});

describe("second backup copy", () => {
  /** Runs docker/backup.sh one time with a fake pg_dump. The second folder has a copy that is 40 days old. */
  function run(dumpWorks: boolean, bucket = "") {
    const d = mkdtempSync(join(tmpdir(), "bk-run-"));
    for (const x of ["bin", "backups", "copy"]) mkdirSync(join(d, x));
    const tool = (name: string, text: string) => {
      writeFileSync(join(d, "bin", name), `#!/bin/sh\n${text}\n`);
      chmodSync(join(d, "bin", name), 0o755);
    };
    tool("pg_dump", dumpWorks ? "echo data" : "exit 1");
    tool("pg_restore", "exit 0");
    tool("rclone", `echo "$1" >> "${d}/rclone.log"`);
    writeFileSync(join(d, "rclone.log"), "");
    const old = new Date(Date.now() - 40 * 864e5);
    writeFileSync(join(d, "copy", "pharmacyms_old.dump"), "good");
    utimesSync(join(d, "copy", "pharmacyms_old.dump"), old, old);
    writeFileSync(join(d, "backups", "last-backup.json"), '{"copyGoodAt":"2026-01-01T00:00:00Z"}');
    execFileSync("sh", ["docker/backup.sh"], {
      stdio: "ignore",
      env: {
        ...process.env,
        PATH: `${join(d, "bin")}:${process.env.PATH}`,
        ONCE: "1",
        BACKUP_DIR: join(d, "backups"),
        COPY_DIR: join(d, "copy"),
        COPY_TO_FOLDER: "yes",
        COPY_BUCKET: bucket,
        UPLOADS_DIRS: "",
        DATABASES: "pharmacyms",
      },
    });
    return {
      files: readdirSync(join(d, "copy")),
      cloud: readFileSync(join(d, "rclone.log"), "utf8").trim().split("\n"),
      status: JSON.parse(readFileSync(join(d, "backups", "last-backup.json"), "utf8")),
    };
  }
  it("the backup fails: the old good copies stay (folder and cloud), and it does not count as a new copy", () => {
    const r = run(false, "bucket");
    expect(r.files).toEqual(["pharmacyms_old.dump"]);
    expect(r.cloud).toEqual(["copy"]);
    expect(r.status).toMatchObject({ ok: false, copyGoodAt: "2026-01-01T00:00:00Z" });
  });
  it("the backup works: the new copy is sent and the old one is removed", () => {
    const r = run(true, "bucket");
    expect(r.files).toHaveLength(1);
    expect(r.files[0]).not.toBe("pharmacyms_old.dump");
    expect(r.cloud).toEqual(["copy", "delete"]);
    expect(r.status).toMatchObject({ ok: true, copy: "ok" });
    expect(r.status.copyGoodAt).not.toBe("2026-01-01T00:00:00Z");
  });
});
