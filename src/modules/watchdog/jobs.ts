// Watchdog: strange activity and system health.
import { cleanOldForms } from "@/lib/once";
import { db } from "@/lib/db";
import { SESSION_DAYS } from "@/lib/auth";
import { isOn } from "@/lib/features";
import { getSettings } from "@/lib/settings";
import { addAlert } from "@/lib/alerts";
import { dayKey } from "@/lib/dates";
import { takeStats } from "@/lib/health";
import { sendTelegram, telegramReady } from "@/modules/outside-alerts/telegram";

/** Looks for strange activity. Runs every 15 minutes, looks back a bit more so nothing is missed. */
export async function watchdogCheck() {
  if (!(await isOn("watchdog"))) return "off";
  const since = new Date(Date.now() - 24 * 36e5);
  const recent = new Date(Date.now() - 30 * 60000);
  const found: string[] = [];
  const perm = "watchdog.view";
  // Big discounts and locked accounts also go to the owner's phone (Telegram),
  // one time each, when the alert is new. On or off: Settings > Rules.
  const settings = await getSettings();
  const phone = async (isNew: boolean, title: string, body: string) => {
    if (isNew && settings.watchOnTelegram && (await telegramReady()))
      await sendTelegram(`🔔 ${settings.branding.name}: ${title}\n${body}`);
  };

  // 1. Many cancels by one person in a day
  const cancels = await db.activityLog.groupBy({
    by: ["userId", "userName"],
    where: { action: "sale.cancel", at: { gte: since } },
    _count: true,
  });
  for (const c of cancels)
    if (c._count >= 3) {
      found.push("cancels");
      await addAlert({
        type: "watchdog",
        level: "warn",
        permission: perm,
        key: `wd:cancel:${c.userId}`,
        onceHours: 24,
        title: `Many cancels: ${c.userName}`,
        body: `${c.userName} cancelled ${c._count} sales in the last 24 hours.`,
        link: `/activity?userId=${c.userId}`,
      });
    }

  // 2. Log in at strange hours (22:00 - 06:00 local time)
  const logins = await db.activityLog.findMany({
    where: { action: "login", at: { gte: recent } },
    select: { id: true, at: true, userName: true, branchId: true, userId: true },
  });
  if (logins.length) {
    const tz = settings.pharmacy.timeZone;
    for (const l of logins) {
      const hm = new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(l.at);
      const h = Number(hm.slice(0, 2));
      if (h >= 22 || h < 6) {
        found.push("night login");
        // once per person per night
        const night = dayKey(new Date(l.at.getTime() + 6 * 36e5), tz);
        await addAlert({
          type: "watchdog",
          level: "info",
          permission: perm,
          key: `wd:login:${l.userId}:${night}`,
          onceHours: 24,
          title: `Log in at night: ${l.userName}`,
          body: `${l.userName} logged in at ${hm}.`,
          link: `/activity?userId=${l.userId}`,
        });
      }
    }
  }

  // 3. Many wrong passwords. (Big discounts and cash differences make their own alert at once.)
  const locked = await db.user.findMany({ where: { lockedAt: { gte: recent } }, select: { id: true, name: true } });
  for (const u of locked) {
    found.push("locked");
    const title = `Account locked: ${u.name}`;
    const text = "Too many wrong passwords. Someone may be guessing the password.";
    const isNew = await addAlert({
      type: "watchdog",
      level: "warn",
      permission: perm,
      key: `wd:lock:${u.id}`,
      onceHours: 6,
      title,
      body: text,
      link: "/workers",
    });
    await phone(isNew, title, text);
  }
  return found.length ? found.join(", ") : "all good";
}

/** System health: database speed, slow pages, errors. Every 5 minutes. */
export async function healthCheck() {
  const t0 = Date.now();
  let ok = true;
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    ok = false;
  }
  const dbMs = Date.now() - t0;
  const stats = takeStats();
  const slow = stats.filter((s) => s.ms > 1500);
  const errors = stats.filter((s) => s.status >= 500).length;
  const note = stats.length
    ? `${stats.length} requests, average ${Math.round(stats.reduce((a, s) => a + s.ms, 0) / stats.length)} ms`
    : "no requests";
  if (!ok) return "db down";
  await db.healthCheck.create({ data: { dbMs, ok, slowCount: slow.length, errors, note } });
  if (slow.length)
    await db.requestStat.createMany({
      data: slow.slice(0, 50).map((s) => ({ at: new Date(s.at), path: s.path, ms: s.ms, status: s.status })),
    });
  if (dbMs > 800)
    await addAlert({
      type: "health",
      level: "warn",
      permission: "watchdog.view",
      key: "health:db",
      onceHours: 2,
      title: "The database is slow",
      body: `It took ${dbMs} ms to answer.`,
      link: "/watchdog",
    });
  // Many errors, and a backup that does not work: outside-alerts/check.ts makes these alerts (bell and Telegram).
  // Before, they were made here too, so each problem was two times in the bell.
  // keep 30 days
  if (Math.random() < 0.05) {
    const old = new Date(Date.now() - 30 * 864e5);
    await db.healthCheck.deleteMany({ where: { at: { lt: old } } });
    await db.requestStat.deleteMany({ where: { at: { lt: old } } });
    await cleanOldForms();
    // Logins that ended by themselves (not used for longer than the auto logout time). Before, a row was removed only
    // when the same browser came back, so the list of logins grew for ever. 7 more days, to be on the safe side.
    const { idleLogoutMinutes } = await getSettings();
    if (idleLogoutMinutes > 0)
      await db.session.deleteMany({
        where: { lastSeenAt: { lt: new Date(Date.now() - idleLogoutMinutes * 60_000 - 7 * 864e5) } },
      });
    // Every login ends after 30 days (see lib/auth.ts), also when the auto logout is off.
    await db.session.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - SESSION_DAYS * 864e5) } } });
  }
  return `db ${dbMs} ms, ${note}`;
}
