// What every page of the staff knows: who is here, the rights, the parts that are on, and the settings.
import { createHash } from "crypto";
import type { AppData } from "@/components/app-context";
import type { CurrentUser } from "./auth";
import { getFeatures } from "./features";
import { getSettings, moneyOf } from "./settings";

export async function appData(user: CurrentUser): Promise<Omit<AppData, "mark">> {
  const [features, s] = await Promise.all([getFeatures(), getSettings()]);
  return {
    user,
    features,
    branding: s.branding,
    calendar: s.calendar,
    idleLogoutMinutes: s.idleLogoutMinutes,
    demo: process.env.DEMO_MODE === "true",
    money: moneyOf(s),
    tax: s.tax,
    receipt: s.receipt,
    payPlaces: {
      mobile: s.payments.mobile.filter((p) => p.on),
      bank: s.payments.bank.filter((p) => p.on),
    },
    counter: {
      scanner: s.scanner,
      blockExpired: s.blockExpired,
      expiryDays: s.expiryDays,
      returnDays: s.returnDays,
      offlineDays: s.offlineDays,
    },
  };
}

/**
 * A short sign for all of this. An open page asks for it again and again (with the number of alerts). When it is
 * another one, the page takes the new rights and settings. Before, a page that stayed open never saw them: on a phone
 * nobody presses "reload", so a worker did not get a new right, and a new mobile money service was not in the list.
 */
export function markOf(data: Omit<AppData, "mark">) {
  const { prefs: _p, sessionId: _s, ...user } = data.user;
  return createHash("sha256")
    .update(JSON.stringify({ ...data, user }))
    .digest("base64url")
    .slice(0, 16);
}
