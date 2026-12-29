// The day in one message, on the owner's phone (Telegram, free). Off at first: Settings > Rules.
import { db } from "@/lib/db";
import { dayKey, formatDayKey } from "@/lib/dates";
import { isOn } from "@/lib/features";
import { formatMoney } from "@/lib/money";
import { READY_ROLES } from "@/lib/permissions";
import { many } from "@/lib/plural";
import { getSettings, moneyOf } from "@/lib/settings";
import { waitingNow } from "@/modules/dashboard/waiting";
import { buildReport, salesByPayment, salesTotal } from "@/modules/reports/service";
import { sendTelegram, telegramReady } from "./telegram";

const SENT_KEY = "_dailySummarySent"; // a row in the Setting table (not shown in Settings): the last day we sent
export const localHour = (timeZone: string, now = new Date()) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));

/** Nobody asks for the summary, so it is made with the rights of the owner. */
export const asOwner = (timeZone: string, name = "Owner") => ({
  id: "owner",
  name,
  phone: "",
  roleName: "Owner",
  roleKeys: ["owner"],
  isSuperAdmin: false,
  allBranches: true,
  permissions: READY_ROLES.find((r) => r.key === "owner")!.permissions,
  branchId: null,
  branchName: null,
  maxDiscount: 100,
  timeZone,
  prefs: {},
  sessionId: "",
});

export async function summaryText(now = new Date()) {
  const s = await getSettings();
  const { timeZone } = s.pharmacy;
  const day = dayKey(now, timeZone);
  const scope = { from: day, to: day, branchId: null, timeZone };
  const cash = (n: number) => formatMoney(n, moneyOf(s));
  const [sum, pays, out, waits] = await Promise.all([
    salesTotal(scope),
    salesByPayment(scope),
    (await isOn("money_out")) ? buildReport(asOwner(timeZone), { type: "money_out", from: day, to: day }) : null,
    waitingNow(asOwner(timeZone)),
  ]);
  const costs = (out?.rows ?? []).filter((r) => !r._total).reduce((n, r) => n + Number(r.cost ?? 0), 0);
  return [
    `📊 ${s.branding.name}: today, ${formatDayKey(day, s.calendar)}`,
    `Net sales: ${cash(sum.net)} (${many(sum.sales, "sale")})`,
    ...pays.map((p) => `- ${p.name}: ${cash(p.net)}`),
    `Profit: ${cash(sum.profit)}`,
    ...(sum.discount ? [`Discounts: ${cash(sum.discount)}`] : []),
    ...(sum.returned ? [`Brought back: ${cash(sum.returned)}`] : []),
    ...(costs ? [`Small costs: ${cash(costs)}`] : []),
    ...waits.map((w) => `${w.level === "danger" ? "❗" : "•"} ${w.count} ${w.label}`),
    ...(process.env.APP_URL ? [process.env.APP_URL] : []),
  ].join("\n");
}

/** The job. It looks every 5 minutes and sends one time a day, at the chosen hour or later. */
export async function dailySummary(now = new Date()) {
  const { dailySummary: d, pharmacy } = await getSettings();
  if (!d.on) return "off";
  if (!(await telegramReady())) return "Telegram is not set up";
  if (localHour(pharmacy.timeZone, now) < d.hour) return "not yet";
  const day = dayKey(now, pharmacy.timeZone);
  const text = await summaryText(now);
  // Take the day first (in one step), so two runs or two servers never send it two times.
  const took = await db.$executeRaw`
    INSERT INTO "Setting" (key, value, "updatedAt") VALUES (${SENT_KEY}, to_jsonb(${day}::text), now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now() WHERE "Setting".value <> EXCLUDED.value`;
  if (!took) return "already sent today";
  const r = await sendTelegram(text);
  // Nobody got it (no internet, Telegram down): give the day back, so the next run tries again.
  // If one person got it, we do not try again: that person would get it many times.
  if (!r.sent) await db.$executeRaw`DELETE FROM "Setting" WHERE key = ${SENT_KEY} AND value = to_jsonb(${day}::text)`;
  return r.ok ? "sent" : `not sent: ${r.error}`;
}
