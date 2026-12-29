// Passwords: saved locked (bcrypt), and checked without stopping the app.
import { describe, it, expect, vi } from "vitest";
import { hash, verify } from "@node-rs/bcrypt";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
import { checkPassword, hashPassword } from "@/lib/auth";

const WORDS = ["demo1234", "ሰላም ለዓለም 123", "x".repeat(100), "a b\tc'\"\\"];

describe("passwords", () => {
  it("a password is saved locked, and only the right one opens it", async () => {
    for (const p of WORDS) {
      const now = await hashPassword(p);
      expect(now).toMatch(/^\$2b\$10\$/);
      expect(await checkPassword(p, now)).toBe(true);
      expect(await verify(p, now)).toBe(true);
      expect(await checkPassword("?" + p, now)).toBe(false);
    }
  });

  it("a broken saved password is just wrong, not a crash", async () => {
    for (const bad of ["", "x", "$2b$10$short"]) expect(await checkPassword("demo1234", bad)).toBe(false);
  });

  it("checking many passwords does not stop the app", async () => {
    const saved = await hash("demo1234", { cost: 10 });
    let last = performance.now();
    let longest = 0;
    const clock = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 5);
    await Promise.all(Array.from({ length: 10 }, () => checkPassword("demo1234", saved)));
    longest = Math.max(longest, performance.now() - last);
    clearInterval(clock);
    expect(longest).toBeLessThan(250);
  });
});
