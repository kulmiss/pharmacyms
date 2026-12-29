// The names on the Watchdog page. A test checks that every alert and every job has one.
import type { BadgeColor } from "@/components/ui";

/** The alerts that the Watchdog page shows. */
export const WATCHDOG_ALERTS: Record<string, { label: string; color: BadgeColor }> = {
  watchdog: { label: "Strange activity", color: "amber" },
  shift_diff: { label: "Cash difference", color: "red" },
  big_discount: { label: "Big discount", color: "amber" },
  many_returns: { label: "Many returns", color: "amber" },
  sale_cancelled: { label: "Cancelled sale", color: "blue" },
  expired_sold: { label: "Expired medicine sold", color: "red" },
  sale_problem: { label: "Sale to check", color: "amber" },
  health: { label: "System", color: "red" },
};

/** Work that the system does by itself. */
export const JOB_NAMES: Record<string, string> = {
  "backup.report": "Look at the daily backup, and tell Telegram",
  "watchdog.check": "Look for strange activity",
  "health.check": "Check system health",
  "outside.alerts": "Send phone alerts (Telegram)",
  "email.send": "Send the emails that wait",
  "email.reports": "Make the morning, week and month emails",
  "telegram.summary": "Send the daily message to Telegram",
  "stock.alerts": "Look for low stock, expiry dates and late bills",
  "email.version": "Tell about a new version by email",
  "email.clean": "Remove old emails",
};
