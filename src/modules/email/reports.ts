// The reports by email. Morning: yesterday. Weekly: last week, on Monday. Monthly: money and tax, on day 1.
// The numbers come from the same place as the Reports page, and each person gets only what this person may see.
import { can, type CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dayKey, formatDayKey, monthOf, moveDay } from "@/lib/dates";
import { isOn } from "@/lib/features";
import { formatMoney, roundTo } from "@/lib/money";
import { many } from "@/lib/plural";
import { getSettings, moneyOf, type Settings } from "@/lib/settings";
import { waitingNow } from "@/modules/dashboard/waiting";
import { asOwner, localHour } from "@/modules/outside-alerts/daily-summary";
import { reportsPdf, reportsXlsx } from "@/modules/reports/export";
import type { ReportType } from "@/modules/reports/kinds";
import {
  addSums,
  buildReport,
  cutReport,
  LIMITS,
  NOTHING,
  reportStop,
  salesByDay,
  type Scope,
  type Sums,
} from "@/modules/reports/service";
import type { Report } from "@/modules/reports/types";
import { emailReady } from "./config";
import { buttonTo, type Change, type Part } from "./look";
import { makePage, peopleFor } from "./people";
import { queueEmail } from "./queue";
import type { Mail } from "./smtp";

export const REPORT_HOUR = 7;
type ReportKind = "morning" | "weekly" | "monthly";
export type DueReport = { kind: ReportKind; key: string; from: string; to: string };

/**
 * Which reports are due now? The computer can be off at 7:00. So a report also comes later: the morning report on the
 * same day, the weekly one until Wednesday, the monthly one until day 5. Not later: then nobody waits for it.
 */
export function dueReports(now: Date, timeZone: string, calendar: Settings["calendar"]): DueReport[] {
  if (localHour(timeZone, now) < REPORT_HOUR) return [];
  const today = dayKey(now, timeZone);
  const yesterday = moveDay(today, -1);
  const out: DueReport[] = [{ kind: "morning", key: `morning:${today}`, from: yesterday, to: yesterday }];
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  if (sinceMonday <= 2) {
    const monday = moveDay(today, -sinceMonday);
    out.push({ kind: "weekly", key: `weekly:${monday}`, from: moveDay(monday, -7), to: moveDay(monday, -1) });
  }
  // The month of the pharmacy: with the Ethiopian calendar it starts on another day.
  const { day } = monthOf(today, calendar);
  if (day <= 5) {
    const first = moveDay(today, 1 - day);
    const last = moveDay(first, -1);
    out.push({
      kind: "monthly",
      key: `monthly:${first}`,
      from: moveDay(last, 1 - monthOf(last, calendar).day),
      to: last,
    });
  }
  return out;
}

/** What is in the files. A report that is off, or that this person may not open, is left out. */
const TYPES: Record<ReportKind, ReportType[]> = {
  morning: ["sales_branch", "sales_worker", "sales_product", "payments", "cash", "returns", "discounts", "cancelled"],
  weekly: [
    "sales_day",
    "sales_branch",
    "sales_worker",
    "sales_product",
    "profit",
    "payments",
    "returns",
    "discounts",
    "cancelled",
  ],
  monthly: ["sales_day", "sales_branch", "payments", "tax", "money_out", "cash", "debts"],
};

/** The days before, to see if it goes up or down: the day before, the week before, or the month before. */
function daysBefore(due: DueReport, calendar: Settings["calendar"]) {
  const to = moveDay(due.from, -1);
  if (due.kind === "monthly") return { from: moveDay(to, 1 - monthOf(to, calendar).day), to, name: "the month before" };
  return due.kind === "weekly"
    ? { from: moveDay(due.from, -7), to, name: "the week before" }
    : { from: to, to, name: "the day before" };
}

/** "12% more than the day before". A small number is counted ("4 more"), money is in percent. */
export function changeText(now: number, before: number, name: string, how: "count" | "percent"): Change {
  const diff = roundTo(now - before, 3);
  if (!diff) return { tone: "same", text: how === "count" ? "Same" : `Same as ${name}` };
  const word = diff > 0 ? "more" : "less";
  const tone = diff > 0 ? "good" : "bad";
  const sign = diff > 0 ? "\u25b2" : "\u25bc";
  if (how === "count") return { tone, text: `${sign} ${Math.abs(diff).toLocaleString("en-US")} ${word}` };
  // From nothing, or from almost nothing, a percent says nothing ("4,000% more").
  const percent = Math.round((Math.abs(diff) / Math.abs(before)) * 100);
  if (before <= 0 || percent > 500) return { tone, text: `${sign} More than ${name}` };
  return { tone, text: `${sign} ${percent < 1 ? "A little" : `${percent}%`} ${word} than ${name}` };
}

const rowsOf = (r?: Report) => (r?.rows ?? []).filter((x) => !x._total);
const sum = (r: Report | undefined, key: string) =>
  roundTo(
    rowsOf(r).reduce((t, x) => t + (Number(x[key]) || 0), 0),
    3,
  );

const weekday = (day: string, weekday: "short" | "long") =>
  new Intl.DateTimeFormat("en-US", { weekday, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** More lines make the email long and slow. The rest is in the files. */
const MAX_LINES = 12;
/** Exported for the tests. */
export function linesPart(title: string, list: LinesPart["list"], withFiles: boolean, total?: string[]): LinesPart {
  const left = list.length - MAX_LINES;
  return {
    kind: "lines",
    title,
    list: list.slice(0, MAX_LINES),
    // One line needs no total.
    total: list.length > 1 ? total : undefined,
    more: left > 0 ? `${left} more ${withFiles ? "in the files" : "in the system, under Reports"}.` : undefined,
  };
}
type LinesPart = Extract<Part, { kind: "lines" }>;

export type MadeReport = Pick<Mail, "subject" | "html" | "text" | "files">;

/** Makes one report for one person. outside = the accountant, who has no login. */
export async function makeReport(due: DueReport, user: CurrentUser, outside = false): Promise<MadeReport> {
  const s = await getSettings();
  const day = (k: string) => formatDayKey(k, s.calendar);
  // The number and its currency stay on one line.
  const cash = (n: number) => formatMoney(n, moneyOf(s)).replace(/ /g, "\u00a0");
  const withFiles = outside || can(user, "reports.export");
  const place = user.allBranches ? "" : ` (${user.branchName})`;
  const cost = can(user, "costs.view");
  const before = daysBefore(due, s.calendar);

  const reports: Report[] = [];
  for (const type of TYPES[due.kind])
    if (!(await reportStop(user, type))) reports.push(await buildReport(user, { type, from: due.from, to: due.to }));
  const get = (type: ReportType) => reports.find((r) => r.type === type);

  const scope: Scope = {
    from: due.from,
    to: due.to,
    branchId: user.allBranches ? null : (user.branchId ?? "__none__"),
    timeZone: user.timeZone,
  };
  const add = async (d: { from: string; to: string }) =>
    (await salesByDay({ ...scope, ...d })).reduce<Sums>((all, { day: _, ...x }) => addSums(all, x), NOTHING);
  const [now, was] = [await add({ from: due.from, to: due.to }), await add(before)];
  const change = (key: "net" | "profit") => changeText(now[key], was[key], before.name, "percent");

  const over = { morning: "Morning report", weekly: "Weekly report", monthly: "Money and tax" }[due.kind];
  const title =
    due.kind === "monthly"
      ? monthOf(due.from, s.calendar).name
      : due.kind === "weekly"
        ? `${day(due.from)} to ${day(due.to)}`
        : `${weekday(due.from, "long")}, ${day(due.from)}`;
  const parts: Part[] = [];
  let preview = `${cash(now.net)}. ${many(now.sales, "sale")}`;
  const hero: Part = {
    kind: "hero",
    label: now.returned ? "Net sales (returns taken away)" : "Net sales",
    value: cash(now.net),
    change: change("net"),
  };
  /** The problems of these days, from the reports. */
  const cashRows = rowsOf(get("cash")).filter((r) => Number(r.diff));
  const cancelled = rowsOf(get("cancelled"));

  if (due.kind === "monthly") {
    parts.push({
      kind: "text",
      text: `${day(due.from)} to ${day(due.to)}${user.allBranches ? ", all branches" : ""}.`,
    });
    parts.push(hero);
    const facts: [string, string][] = [["Sales", now.sales.toLocaleString("en-US")]];
    facts.push([s.tax.name || "Tax", cash(now.tax)]);
    if (cost) facts.push(["Profit (without tax)", cash(now.profit)]);
    if (now.discount) facts.push(["Discounts", cash(now.discount)]);
    if (now.returned) facts.push(["Given back to customers", cash(now.returned)]);
    if (get("money_out")) {
      facts.push(["Small costs", cash(sum(get("money_out"), "cost"))]);
      facts.push(["Taken to the bank", cash(sum(get("money_out"), "bank"))]);
    }
    if (get("cash")) facts.push(["Cash difference of all shifts", cash(sum(get("cash"), "diff"))]);
    if (get("debts")) facts.push(["We owe suppliers now", cash(sum(get("debts"), "debt"))]);
    parts.push({ kind: "facts", title: "This month", list: facts });
    preview += `. ${s.tax.name || "Tax"}: ${cash(now.tax)}`;
    const tax = rowsOf(get("tax"));
    if (tax.length > 1)
      parts.push(
        linesPart(
          s.tax.name || "Tax",
          tax.map((r) => ({ name: String(r.name), sub: `of ${cash(Number(r.noTax))}`, values: [cash(Number(r.tax))] })),
          withFiles,
        ),
      );
  } else {
    // The problems come first: what waits now, then what was wrong on these days.
    const waits = await waitingNow(user);
    const wrong = [
      { count: cashRows.length, label: `${cashRows.length === 1 ? "shift" : "shifts"} with a cash difference` },
      { count: cancelled.length, label: `${cancelled.length === 1 ? "sale was" : "sales were"} cancelled` },
    ].filter((x) => x.count);
    const list = [...wrong, ...waits.map(({ count, label }) => ({ count, label }))];
    parts.push(
      list.length
        ? { kind: "todo", title: "Please look at this", list }
        : { kind: "note", tone: "ok", text: "All good. Nothing waits for you." },
    );
    if (list.length) preview = `${many(list.length, "thing")} to look at. ${preview}`;
    parts.push(hero);
    parts.push({
      kind: "stats",
      list: [
        {
          label: "Sales",
          value: now.sales.toLocaleString("en-US"),
          change: changeText(now.sales, was.sales, "", "count"),
        },
        ...(cost ? [{ label: "Profit", value: cash(now.profit), change: change("profit") }] : []),
      ],
    });
    const facts: [string, string][] = [];
    if (now.discount) facts.push(["Discounts", cash(now.discount)]);
    if (now.returned) facts.push(["Given back to customers", cash(now.returned)]);
    if (facts.length) parts.push({ kind: "facts", list: facts });
    const week = await salesByDay({ ...scope, from: moveDay(due.to, -6) });
    parts.push({
      kind: "bars",
      title: "Net sales each day",
      list: week.map((d) => ({
        label: weekday(d.day, "short"),
        value: d.net,
        on: due.kind === "morning" && d.day === due.to,
      })),
    });
  }
  if (user.allBranches) {
    const branches = rowsOf(get("sales_branch"));
    parts.push(
      linesPart(
        "Branches",
        branches.map((r) => ({
          name: String(r.name),
          sub: [many(Number(r.sales), "sale"), ...(cost ? [`profit ${cash(Number(r.profit))}`] : [])].join(", "),
          values: [cash(Number(r.net))],
        })),
        withFiles,
        [cash(now.net)],
      ),
    );
  }
  if (due.kind !== "monthly") {
    if (cashRows.length)
      parts.push(
        linesPart(
          "Cash differences",
          cashRows.map((r) => ({
            name: String(r.who),
            sub: r.branch ? String(r.branch) : undefined,
            values: [cash(Number(r.diff))],
          })),
          withFiles,
        ),
      );
    parts.push({
      ...linesPart(
        "Best products",
        rowsOf(get("sales_product"))
          .slice(0, 5)
          .map((r) => ({ name: String(r.name), sub: String(r.qty), values: [cash(Number(r.net))] })),
        withFiles,
      ),
    });
  }
  parts.push(
    linesPart(
      "How customers paid",
      rowsOf(get("payments")).map((r) => ({
        name: String(r.name),
        sub: Number(r.back) ? `${cash(Number(r.back))} given back` : undefined,
        values: [cash(Number(r.net))],
      })),
      withFiles,
    ),
  );

  if (withFiles) parts.push({ kind: "text", text: "All details are in the Excel file and in the PDF file." });
  if (!outside) parts.push(...buttonTo(`Open ${s.branding.name}`, due.kind === "morning" ? "/" : "/reports"));

  const name = `${due.kind}-${due.from}${due.to === due.from ? "" : `-to-${due.to}`}`;
  // Empty reports make the files long for nothing.
  const full = reports.filter((r, i) => !i || r.rows.length);
  const files = withFiles
    ? [
        {
          name: `${name}.xlsx`,
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          data: await reportsXlsx(full, s.branding.name, s.calendar),
        },
        {
          name: `${name}.pdf`,
          type: "application/pdf",
          data: await reportsPdf(
            full.map((r) => cutReport(r, LIMITS.pdf)),
            s.branding.name,
            s.calendar,
          ),
        },
      ]
    : undefined;
  return {
    subject: `${over}: ${due.kind === "morning" ? day(due.from) : title}${place}`,
    ...(await makePage(title, parts, outside ? "outside" : "normal", { over: over + place, preview })),
    files,
  };
}

/** The job. It looks every 5 minutes, and each report goes to each person one time. */
export async function emailReports(now = new Date()) {
  if (!(await emailReady())) return "off";
  if (!(await isOn("reports"))) return "reports are off";
  const s = await getSettings();
  const due = dueReports(now, s.pharmacy.timeZone, s.calendar);
  const jobs: { due: DueReport; user: CurrentUser; to: string; outside: boolean }[] = [];
  for (const d of due)
    for (const p of await peopleFor(d.kind)) jobs.push({ due: d, user: p.user, to: p.email, outside: false });
  const monthly = due.find((d) => d.kind === "monthly");
  if (monthly && s.accountantEmail)
    // The accountant has no login. This is the same as the owner sees.
    jobs.push({
      due: monthly,
      user: { ...asOwner(s.pharmacy.timeZone), id: "accountant" },
      to: s.accountantEmail,
      outside: true,
    });

  const keyOf = (j: (typeof jobs)[number]) => `${j.due.key}:${j.user.id}`;
  const done = new Set(
    (await db.emailLog.findMany({ where: { key: { in: jobs.map(keyOf) } }, select: { key: true } })).map((r) => r.key),
  );
  // People who see the same thing get the same report: it is made one time.
  const made = new Map<string, MadeReport>();
  let n = 0;
  for (const j of jobs) {
    if (done.has(keyOf(j))) continue;
    const same = [
      j.due.key,
      j.outside,
      j.user.allBranches ? "all" : j.user.branchId,
      ...[...j.user.permissions].sort(),
    ].join("|");
    const mail = made.get(same) ?? (await makeReport(j.due, j.user, j.outside));
    made.set(same, mail);
    const userId = j.outside ? undefined : j.user.id;
    if (await queueEmail({ kind: j.due.kind, key: keyOf(j), to: j.to, userId, ...mail })) n++;
  }
  return n ? `${many(n, "report")} made` : "nothing new";
}
