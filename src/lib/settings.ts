import { db } from "./db";
import { FALLBACK_COMPANY_NAME, companyName } from "./company";
import type { Calendar } from "./dates";
import type { Money } from "./money";
import { DEFAULT_WEBSITE } from "./website";

export { FALLBACK_COMPANY_NAME, companyName };

/** One mobile money service or bank that customers can pay with. id never changes, so old sales keep their name. */
export type PayPlace = { id: string; name: string; on: boolean };

// All settings with their starting values. No rule of one country is here: each pharmacy sets its own.
export const DEFAULT_SETTINGS = {
  branding: {
    name: FALLBACK_COMPANY_NAME,
    slogan: "Your health, our care",
    logoUrl: "" as string,
    loginImageUrl: "" as string,
    brandColor: "#0f766e",
  },
  // The country and the money. The setup page asks for them one time, before the first work.
  pharmacy: {
    setupDone: false,
    country: "" as string, // two letters, like "KE". Only to fill in the boxes below
    currency: "" as string, // three letters, like "KES"
    decimals: 2, // numbers after the dot in money
    timeZone: "UTC",
    phoneCode: "" as string, // like "+254"
    phoneLength: 9,
    phoneLengthMax: null as number | null,
  },
  calendar: "gregorian" as Calendar, // how dates look
  // Tax. inside = the prices already have the tax in them; else it is added at the end of the sale.
  tax: { on: false, name: "Tax", percent: 0, number: "" as string, inside: true },
  receipt: {
    paper: 80 as 80 | 58, // width of the receipt paper in mm
    top: "" as string, // extra text under the name of the pharmacy
    bottom: "Thank you. Get well soon!" as string,
    showLogo: true,
    showWorker: true,
  },
  // Cash is always there. The pharmacy types the names of its mobile money services and banks.
  payments: { mobile: [] as PayPlace[], bank: [] as PayPlace[] },
  // Selling
  scanner: false, // a barcode scanner is used at the counter
  blockExpired: false, // true = expired medicine cannot be sold. false = only a red warning
  expiryDays: [30, 60, 90] as number[], // warn this many days before the expiry date
  returnDays: 7, // a customer can bring medicine back this many days after the sale
  offlineDays: 7, // a computer can sell without internet this many days after its last contact with the server
  bigDiscount: 20, // an alert goes out when a discount is bigger than this percent
  manyReturns: 5, // an alert goes out when one worker takes back this many times on one day
  messageTexts: {
    resetCode: "{company}: Your code to set a new password is {code}. Do not share it.",
  },
  // Daily summary on Telegram (it is free). hour = the hour at the pharmacy, like 20 = 8 in the evening.
  dailySummary: { on: false, hour: 20 },
  // After each good daily backup, on Telegram: message = "the backup worked", file = the locked database file.
  // The file is sent only when the backup has a password (BACKUP_PASSWORD in .env).
  backupOnTelegram: { message: true, file: true },
  // Also send these Watchdog alerts to Telegram: money differences, big discounts, locked accounts.
  watchOnTelegram: true,
  // The accountant gets the monthly report by email, and needs no login. Empty = nobody.
  accountantEmail: "",
  idleLogoutMinutes: 30,
  // Login safety. Only the super admin can change it (Settings > Login safety).
  loginLimits: { wrongPasswords: 5, lockMinutes: 60 },
  smsCost: 0.05, // US dollars for one SMS, used only if Twilio gives no price
  // The website: colors, texts and pictures (Website page). Only the super admin can change it.
  website: DEFAULT_WEBSITE,
};

export type Settings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof Settings;

/** The saved value, with the starting value for each part that is not saved yet (a part that came with an update). */
function mix(start: unknown, saved: unknown) {
  if (saved === undefined || saved === null) return start;
  return start && typeof start === "object" && !Array.isArray(start) ? { ...start, ...(saved as object) } : saved;
}

// One copy for the whole app (pages and API load their own copy of this file), so a change shows everywhere at once.
const store = globalThis as unknown as { __pharmacymsSettings?: { at: number; value: Settings } | null };

export async function getSettings(): Promise<Settings> {
  const cache = store.__pharmacymsSettings;
  if (cache && Date.now() - cache.at < 5000) return cache.value;
  const rows = await db.setting.findMany();
  const value = structuredClone(DEFAULT_SETTINGS) as Settings;
  for (const r of rows) {
    const k = r.key as SettingKey;
    if (k in value) {
      (value as Record<string, unknown>)[k] = mix(DEFAULT_SETTINGS[k], r.value);
    }
  }
  // Never show an empty company name.
  value.branding = { ...value.branding, name: companyName(value.branding.name) };
  store.__pharmacymsSettings = { at: Date.now(), value };
  return value;
}

/** The money of the pharmacy, for formatMoney() and roundTo(). */
export const moneyOf = (s: Pick<Settings, "pharmacy">): Money => ({
  currency: s.pharmacy.currency,
  decimals: s.pharmacy.decimals,
});

/** "Today", days and hours are in the time zone of the pharmacy. */
export const pharmacyTimeZone = async () => (await getSettings()).pharmacy.timeZone;

export async function saveSetting<K extends SettingKey>(key: K, value: Settings[K]) {
  await db.setting.upsert({
    where: { key },
    create: { key, value: value as never },
    update: { value: value as never },
  });
  store.__pharmacymsSettings = null;
}

/**
 * Changes a setting that has many parts. change = gets the newest value and gives the new one.
 * Two people who save at the same moment wait for each other, so both changes stay.
 */
export async function changeSetting<K extends SettingKey>(key: K, change: (now: Settings[K]) => Settings[K]) {
  const value = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setting:${key}`}))`;
    const row = await tx.setting.findUnique({ where: { key } });
    const next = change(mix(DEFAULT_SETTINGS[key], row?.value) as Settings[K]);
    await tx.setting.upsert({
      where: { key },
      create: { key, value: next as never },
      update: { value: next as never },
    });
    return next;
  });
  store.__pharmacymsSettings = null;
  return value;
}
