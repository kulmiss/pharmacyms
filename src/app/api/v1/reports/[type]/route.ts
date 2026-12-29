import { fail, query, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { can } from "@/lib/auth";
import { dayKey, moveDay } from "@/lib/dates";
import { getSettings } from "@/lib/settings";
import { reportToPdf, reportToXlsx } from "@/modules/reports/export";
import type { ReportType } from "@/modules/reports/kinds";
import { buildReport, LIMITS } from "@/modules/reports/service";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** 31 February becomes 3 March: then it is no real day. */
function realDay(value: string) {
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}
function dayOr(value: string | null, other: string) {
  if (!value) return other;
  if (!DAY.test(value) || value < "2000" || value > "2100" || realDay(value) !== value)
    return fail(400, "Please pick a real date.", "from");
  return value;
}

/** One report: on the screen, or as a file (format = xlsx or pdf). */
export const GET = route({ perm: "reports.view", feature: "reports" }, async ({ req, user, params }) => {
  const q = query(req);
  const format = q.get("format");
  if (format && !["xlsx", "pdf"].includes(format)) fail(400, "Please pick Excel or PDF.");
  if (format && !can(user, "reports.export")) fail(403, "Your role cannot download reports.");
  const today = dayKey(new Date(), user.timeZone);
  const to = dayOr(q.get("to"), today);
  const report = await buildReport(user, {
    type: params.type as ReportType,
    from: dayOr(q.get("from"), moveDay(to, -29)),
    to,
    branchId: q.get("branchId"),
    limit: format === "xlsx" ? undefined : format === "pdf" ? LIMITS.pdf : LIMITS.screen,
  });
  if (!format) return report;
  const { branding, calendar } = await getSettings();
  const file = await (format === "xlsx" ? reportToXlsx : reportToPdf)(report, branding.name, calendar);
  await logActivity({
    user,
    action: "report.download",
    entity: "report",
    entityId: report.type,
    summary: `Downloaded the report "${report.title}" (${format === "xlsx" ? "Excel" : "PDF"})`,
  });
  return file;
});
