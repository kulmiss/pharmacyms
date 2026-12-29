// Alerts that the owner must know at once: in the bell, and on the phone (Telegram, free).
// On or off: Settings > Rules. Each one goes out one time, when the alert is new.
import { addAlert } from "@/lib/alerts";
import { getSettings } from "@/lib/settings";
import { sendTelegram, telegramReady } from "./telegram";

/** The alerts that the Watchdog page shows. */
export const WATCHDOG_TYPES = [
  "watchdog",
  "health",
  "shift_diff",
  "big_discount",
  "many_returns",
  "sale_cancelled",
  "expired_sold",
  "sale_problem",
];

export async function tellOwner(a: Parameters<typeof addAlert>[0]) {
  if (!(await addAlert(a))) return false;
  // Next to the work of the person: a slow Telegram must not make a sale slow.
  void (async () => {
    const s = await getSettings();
    if (s.watchOnTelegram && (await telegramReady()))
      await sendTelegram(`🔔 ${s.branding.name}: ${a.title}\n${a.body ?? ""}`);
  })().catch((e) => console.error("An alert could not go to Telegram", e));
  return true;
}
