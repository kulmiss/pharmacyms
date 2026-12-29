// Reports, emails and alerts: the rules without a database.
import { describe, expect, it } from "vitest";
import { READY_ROLES } from "@/lib/permissions";
import { REPORTS, reportsFor } from "@/modules/reports/kinds";
import { cutReport } from "@/modules/reports/service";
import type { Report } from "@/modules/reports/types";
import { someNames, whatIsNew } from "@/modules/stock/new-alerts";

const role = (key: string) => READY_ROLES.find((r) => r.key === key)!;
const keys = (key: string, off: string[] = []) => reportsFor(role(key), (f) => !off.includes(f)).map((r) => r.key);

it("the owner and the accountant can open every report, a manager all but the debts", () => {
  expect(keys("owner")).toHaveLength(REPORTS.length);
  expect(keys("accountant")).toHaveLength(REPORTS.length);
  expect(REPORTS.filter((r) => !keys("manager").includes(r.key)).map((r) => r.key)).toEqual(["debts"]);
  expect(keys("owner", ["buying", "returns"])).not.toEqual(expect.arrayContaining(["debts"]));
});

describe("a long report", () => {
  const report = (n: number) =>
    ({
      rows: [...Array.from({ length: n }, (_, i) => ({ name: `P${i}`, net: 1 })), { _total: true, net: n }],
    }) as unknown as Report;
  it("is cut, says so, and keeps the total of all lines", () => {
    const r = cutReport(report(20_000), 500);
    expect(r.rows).toHaveLength(501);
    expect(r.rows.at(-1)).toMatchObject({ _total: true, net: 20_000 });
    expect(r.warning).toContain("only the first 500 of 20,000 lines");
  });
  it("a short one stays as it is", () => expect(cutReport(report(500), 500).warning).toBeUndefined());
});

describe("stock alerts", () => {
  const t = (key: string, branchId = "a") => ({ key, name: key.toUpperCase(), branchId });
  it("tells only what is new, for each branch", () => {
    const news = whatIsNew([t("1"), t("2"), t("3", "b")], ["1"]);
    expect([...news]).toEqual([
      ["a", [t("2")]],
      ["b", [t("3", "b")]],
    ]);
    expect(whatIsNew([t("1")], ["1", "2"]).size).toBe(0);
  });
  it("many names stay short", () => {
    expect(someNames(["A", "B"])).toBe("A, B");
    expect(someNames(["A", "B", "C", "D", "E", "F", "G"])).toBe("A, B, C, D, E and 2 more");
  });
});
