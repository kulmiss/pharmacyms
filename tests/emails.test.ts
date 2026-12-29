// Emails: who gets what, when a report is due, how an email looks, and the easy words for errors. No database.
import { describe, expect, it } from "vitest";
import { EMAIL_KINDS, kindsFor } from "@/modules/email/kinds";
import { buttonTo, LOGO_ID, makeEmail, type Part } from "@/modules/email/look";
import { providerOf } from "@/modules/email/providers";
import { mailProblem } from "@/modules/email/smtp";
import { READY_ROLES } from "@/lib/permissions";

const role = (key: string) => {
  const r = READY_ROLES.find((x) => x.key === key)!;
  return { isSuperAdmin: !!r.isSuperAdmin, allBranches: !!r.allBranches, permissions: [...r.permissions] };
};
const kinds = (key: string) =>
  kindsFor(role(key))
    .map((k) => k.key)
    .sort();

describe("who gets which email", () => {
  it("the owner gets reports and money, but nothing about the backup or the system", () => {
    expect(kinds("owner")).toEqual(["login", "money_diff", "monthly", "morning", "weekly"]);
  });
  it("the super admin gets only the system, new versions and the own login", () => {
    expect(kinds("super_admin")).toEqual(["login", "system", "version"]);
  });
  it("the accountant gets reports and money, a manager the morning report and the cash of the branch", () => {
    expect(kinds("accountant")).toEqual(["login", "money_diff", "monthly", "morning", "weekly"]);
    expect(kinds("manager")).toEqual(["money_diff", "morning"]);
  });
  it("cashiers, pharmacists and stock workers get nothing", () => {
    for (const r of ["cashier", "pharmacist", "stock_worker"]) expect(kinds(r), r).toEqual([]);
  });
  it("only safety emails are always on", () => {
    expect(EMAIL_KINDS.filter((k) => k.always).map((k) => k.key)).toEqual(["system", "login"]);
  });
});

describe("the look of an email", () => {
  const page = (parts: Part[]) => ({ company: "C", color: "#2563eb", title: "T", parts, foot: "F" });
  it("what people type can not become a part of the page", () => {
    const x = "<img src=x onerror=1><b>";
    const parts: Part[] = [
      { kind: "text", text: x },
      { kind: "note", text: x, tone: "warn" },
      { kind: "hero", label: x, value: x, change: { tone: "bad", text: x }, more: [{ value: x }] },
      { kind: "stats", list: [{ label: x, value: x, change: { tone: "good", text: x } }] },
      { kind: "todo", title: x, list: [{ count: 1, label: x, sub: x }] },
      { kind: "bars", title: x, list: [{ label: x, value: 1, on: true }] },
      { kind: "lines", title: x, list: [{ name: x, sub: x, values: [x] }], total: [x], more: x },
      { kind: "facts", title: x, list: [[x, x]] },
      { kind: "list", title: x, list: [x] },
      { kind: "button", label: x, url: 'https://a.example/"><b>' },
    ];
    const e = makeEmail({ company: x, color: "red;}", title: x, over: x, preview: x, parts, foot: x });
    expect(e.html).not.toMatch(/<img|<b>|red;/);
    expect(e.html).not.toContain('example/"');
    expect(e.text).toContain(x); // plain text: shown as it is, never run
  });
  it("nothing is loaded from the internet: the logo travels inside the email", () => {
    const e = makeEmail({ ...page([]), logo: true });
    expect(e.html.match(/src="[^"]*"/g)).toEqual([`src="cid:${LOGO_ID}"`]);
    expect(e.html).not.toMatch(/https?:|url\(|<script|<link/);
  });
  it("days without money do not break the bars", () => {
    const list = ["Mon", "Tue"].map((label) => ({ label, value: 0, on: label === "Tue" }));
    expect(makeEmail(page([{ kind: "bars", title: "Money", list }])).html).not.toMatch(/NaN|Infinity/);
  });
  it("no button when the system has no real web address", () => {
    for (const base of ["", "http://localhost:3000", "http://127.0.0.1"])
      expect(buttonTo("Open", "/x", base)).toEqual([]);
    expect(buttonTo("Open", "/x", "https://pharmacy.example/")).toEqual([
      { kind: "button", label: "Open", url: "https://pharmacy.example/x" },
    ]);
  });
});

describe("errors of the email company in easy words", () => {
  it("knows what is wrong", () => {
    const p = (e: Parameters<typeof mailProblem>[0], gmail = false) => mailProblem(e, gmail);
    expect(
      p({ code: "EAUTH", responseCode: 535, response: "535 5.7.8 Username and Password not accepted" }, true),
    ).toEqual({
      what: "login",
      text: expect.stringContaining("App password"),
    });
    expect(p({ code: "EAUTH", responseCode: 535 }).text).toBe("The login or the password is wrong. Please check both.");
    expect(p({ code: "EDNS", message: "getaddrinfo ENOTFOUND x" }).what).toBe("later");
    expect(p({ code: "ETIMEDOUT", message: "Connection timeout" }).text).toContain("does not answer");
    expect(p({ responseCode: 550, response: "550 5.4.5 Daily user sending limit exceeded" }).what).toBe("later");
    expect(p({ code: "EENVELOPE", responseCode: 550, response: "550 5.1.1 No such user" }).what).toBe("address");
    expect(p({ responseCode: 421, response: "421 try later" }).what).toBe("later");
  });
  it("the quick choices", () => {
    expect(providerOf("gmail")).toMatchObject({ host: "smtp.gmail.com", port: 465 });
    expect(providerOf("brevo")).toMatchObject({ port: 587, login: "own" });
    expect(providerOf("nothing").key).toBe("other");
  });
});
