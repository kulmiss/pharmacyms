// This system was made from the code of an older system for sending boxes. None of its words may be left,
// and the update button must never look at the old project.
import { describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import { readFileSync } from "fs";

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !/^(package-lock\.json|assets\/|src\/lib\/countries\.ts|tests\/no-old-words)/.test(f))
  .filter((f) => !/\.(png|jpe?g|webp|ico|woff2?|ttf|pdf|xlsx)$/i.test(f));

const OLD_WORDS =
  /cargo|shipment|parcel|airline|airport|flight|\bdrivers?\b(?!: json-file)|\bbirr\b|\baddis\b|waybill|loyalty|whatsapp|courier|pickup|picked up|\btrack a|tracking code|sticker/i;

describe("no words of the old system", () => {
  it("looks at many files", () => expect(files.length).toBeGreaterThan(200));
  it("finds none", () => {
    const found = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) => (OLD_WORDS.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 140)}`] : [])),
    );
    expect(found).toEqual([]);
  });
});
