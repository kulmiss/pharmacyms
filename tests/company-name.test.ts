// The company name. Users must only see Settings > Branding > Company name, never a fixed "PharmacyMS" text.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { companyName, FALLBACK_COMPANY_NAME } from "@/lib/company";
import { HELP_TOPICS, topicsFor, topicText } from "@/modules/help/content";

const ROOT = join(__dirname, "..");
// Folders with code or files that users can see.
const LOOK_IN = ["src", "public", "prisma"];
// The one file that is allowed to have the name: it holds the fallback.
const ALLOWED = ["src/lib/company.ts"];
// "PharmacyMS", "Pharmacy MS"... but not code names like __pharmacymsSettings or "pharmacyms-files" (users never see them).
const FIXED_NAME = /(?<![_a-zA-Z])Pharmacy[\s_-]*MS(?![a-zA-Z])/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n === "migrations") return [];
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("company name", () => {
  it("no fixed 'PharmacyMS' text in pages, messages, help, PDFs or demo data", () => {
    const found: string[] = [];
    for (const top of LOOK_IN) {
      for (const f of files(join(ROOT, top))) {
        if (!/\.(tsx?|jsx?|mjs|json|svg|html|css|md|txt|prisma)$/.test(f)) continue;
        const rel = relative(ROOT, f).split(sep).join("/");
        if (ALLOWED.includes(rel)) continue;
        readFileSync(f, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (line.match(FIXED_NAME)) found.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
          });
      }
    }
    expect(
      found,
      "Use the company name from the settings (companyName / branding.name), not a fixed name:\n" + found.join("\n"),
    ).toEqual([]);
  });

  it("the check really catches a fixed name (so it can not pass by mistake)", () => {
    for (const bad of ["PharmacyMS", "Pharmacy MS", "Pharmacy-MS", "Welcome to PharmacyMS!"])
      expect(bad.match(FIXED_NAME), bad).not.toBeNull();
    for (const ok of ["__pharmacymsSettings", "Pharmacy service", "the pharmacy moves"])
      expect(ok.match(FIXED_NAME), ok).toBeNull();
  });

  it("an empty name falls back to the default name", () => {
    expect(companyName("Sky Pharmacy")).toBe("Sky Pharmacy");
    expect(companyName("  Sky Pharmacy  ")).toBe("Sky Pharmacy");
    for (const empty of ["", "   ", null, undefined]) expect(companyName(empty)).toBe(FALLBACK_COMPANY_NAME);
  });

  it("the help page shows the company name", () => {
    const v = { can: () => true, on: () => true, isOwner: true, company: "Sky Pharmacy" };
    const topics = topicsFor(v);
    const what = topics.find((t) => t.id === "what")!;
    expect(what.title).toBe("What is Sky Pharmacy?");
    const all = topics.map(topicText).join(" ");
    expect(all).toContain("sky pharmacy");
    expect(all).not.toContain("{{company}}");
    // The help that tells owners they can type {company} in message texts stays as it is.
    expect(all).toContain("{company}");
    // No name given: the fallback is used.
    expect(topicsFor({ ...v, company: "" }).find((t) => t.id === "what")!.title).toBe(
      `What is ${FALLBACK_COMPANY_NAME}?`,
    );
    // The raw topics still have the word to fill in.
    expect(HELP_TOPICS.find((t) => t.id === "what")!.title).toContain("{{company}}");
  });
});
