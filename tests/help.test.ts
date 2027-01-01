import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fillCompany, HELP_TOPICS, topicsFor, topicsOfPage, topicText } from "@/modules/help/content";
import { NAV } from "@/components/nav";
import { READY_ROLES } from "@/lib/permissions";

const ALL_ON = () => true;
function viewer(key: string, features: (f: string) => boolean = ALL_ON) {
  const r = READY_ROLES.find((x) => x.key === key)!;
  return {
    can: (p: string) => r.isSuperAdmin || r.permissions.includes(p),
    on: features,
    isOwner: r.isSuperAdmin || r.key === "owner",
  };
}
const ids = (key: string, f?: (x: string) => boolean) => topicsFor(viewer(key, f)).map((t) => t.id);
const GENERAL = HELP_TOPICS.filter((t) => t.part === "general").map((t) => t.id);

describe("Help guide", () => {
  it("every role sees all general topics", () => {
    for (const r of READY_ROLES) for (const g of GENERAL) expect(ids(r.key)).toContain(g);
  });

  it("any name of the pharmacy is right in the help, also with a $", () => {
    const topic = { ...HELP_TOPICS[0], blocks: [{ p: "We are {{company}}." }] };
    expect(fillCompany(topic, "Save $$ & $& Go").blocks[0]).toEqual({ p: "We are Save $$ & $& Go." });
  });

  it("a cashier sees no owner work", () => {
    for (const no of ["workers-manage", "settings", "features", "two-step", "website"])
      expect(ids("cashier")).not.toContain(no);
  });

  it("owner sees owner work and two-step login, not feature switches", () => {
    const o = ids("owner");
    expect(o).toEqual(expect.arrayContaining(["two-step", "settings", "branches", "workers-manage", "roles"]));
    for (const only of ["features", "website", "update-and-backup", "email-setup"]) {
      expect(o).not.toContain(only);
      expect(ids("super_admin")).toContain(only);
    }
  });

  it("a feature that is OFF hides its help", () => {
    expect(ids("owner")).toContain("watchdog");
    expect(ids("owner", (f) => f !== "watchdog")).not.toContain("watchdog");
  });

  it("the words that the search box gives as an example find something", () => {
    const page = readFileSync("src/app/(app)/help/page.tsx", "utf8");
    const words = /Search the help, like: ([^"]+)"/.exec(page)![1].split(", ");
    expect(words.length).toBeGreaterThan(1);
    for (const r of READY_ROLES)
      for (const w of words)
        expect(
          topicsFor(viewer(r.key)).some((t) => topicText(t).includes(w)),
          `${r.key}: ${w}`,
        ).toBe(true);
  });

  it("topic ids are unique and search text has the words", () => {
    expect(new Set(HELP_TOPICS.map((t) => t.id)).size).toBe(HELP_TOPICS.length);
    expect(topicText(HELP_TOPICS.find((t) => t.id === "login")!)).toContain("forgot password");
  });

  it("every page in the menu has help, for every role that can open the page", () => {
    const missing: string[] = [];
    for (const r of READY_ROLES) {
      const v = viewer(r.key);
      for (const page of NAV.flatMap((g) => g.items)) {
        if (["/", "/help"].includes(page.href) || (page.perm && ![page.perm].flat().some(v.can))) continue;
        const found = topicsOfPage(page.href, topicsFor(v)).filter((t) =>
          [t.page?.href.split("?")[0], ...(t.also ?? [])].includes(page.href),
        );
        if (!found.length) missing.push(`${r.name}: ${page.href}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("finds the help of a page, also of a page inside another one", () => {
    const at = (path: string) => topicsOfPage(path, HELP_TOPICS).map((t) => t.id);
    expect(at("/returns")).toEqual(["take-back", "returns-list"]);
    expect(at("/products/abc")).toEqual(at("/products"));
    expect(at("/settings")).toContain("settings");
    expect(at("/")).toEqual([]);
    expect(at("nothing")).toEqual([]);
    expect(at("https://example.com/x")).toEqual([]);
  });

  it("every button that the help names is really in the system", () => {
    const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" }).split("\n");
    const code = files
      .filter((f) => /\.tsx?$/.test(f) && !f.includes("modules/help/"))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
      .replace(/\s+/g, " ");
    // Buttons of the phone itself, an example with numbers, and a word that has a name in it.
    const others = ["Add to Home screen", "Add to Home Screen", "Install app", "Showing 1 to 25 of 754"];
    const texts = (x: unknown): string[] =>
      typeof x === "string" ? [x] : x && typeof x === "object" ? Object.values(x).flatMap(texts) : [];
    const named = HELP_TOPICS.flatMap((t) => texts(t.blocks)).flatMap((x) =>
      [...x.matchAll(/"([A-Z][^"{]+)"/g)].map((m) => m[1].replace(/ \.\.\.$/, "")),
    );
    expect(named.length).toBeGreaterThan(80);
    expect(named.filter((n) => !others.includes(n) && !code.includes(n))).toEqual([]);
  });
});
