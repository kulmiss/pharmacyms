import { db } from "@/lib/db";
import { lockSecret, openSecret } from "@/lib/secret-box";

// Where the Twilio keys come from.
// 1. Settings > Messages (Twilio), typed by the super admin. Saved in the database. The token is locked (encrypted).
// 2. If nothing is saved there, the .env file (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, ...), like before.
// The super admin can also turn all messages off here, without deleting the keys.
// These keys are NOT part of the normal settings list, so the owner never sees them.

export type TwilioConfig = {
  on: boolean;
  source: "settings" | "env" | "none";
  accountSid: string;
  authToken: string;
  smsFrom: string;
  /** The saved token could not be opened (SETTINGS_KEY is missing or was changed). */
  tokenUnreadable: boolean;
};

/** What we keep in the database (Setting "twilio"). */
type Saved = {
  on?: boolean;
  accountSid?: string;
  authTokenLocked?: string;
  smsFrom?: string;
};

const ROW_KEY = "twilio";
const store = globalThis as unknown as { __pharmacymsTwilio?: { at: number; value: TwilioConfig } | null };

function fromEnv(): Omit<TwilioConfig, "on" | "source" | "tokenUnreadable"> {
  const e = process.env;
  return {
    accountSid: e.TWILIO_ACCOUNT_SID ?? "",
    authToken: e.TWILIO_AUTH_TOKEN ?? "",
    smsFrom: e.TWILIO_SMS_FROM ?? "",
  };
}

async function readSaved(): Promise<Saved | null> {
  const row = await db.setting.findUnique({ where: { key: ROW_KEY } });
  return (row?.value as Saved | null) ?? null;
}

export async function getTwilioConfig(): Promise<TwilioConfig> {
  const cache = store.__pharmacymsTwilio;
  if (cache && Date.now() - cache.at < 5000) return cache.value;
  const saved = await readSaved();
  const on = saved?.on ?? true;
  let value: TwilioConfig;
  if (saved?.accountSid) {
    const token = saved.authTokenLocked ? openSecret(saved.authTokenLocked) : "";
    value = {
      on,
      source: "settings",
      accountSid: saved.accountSid,
      authToken: token ?? "",
      smsFrom: saved.smsFrom ?? "",
      tokenUnreadable: !!saved.authTokenLocked && token === null,
    };
  } else {
    const env = fromEnv();
    value = { on, source: env.accountSid ? "env" : "none", ...env, tokenUnreadable: false };
  }
  store.__pharmacymsTwilio = { at: Date.now(), value };
  return value;
}

export function clearTwilioCache() {
  store.__pharmacymsTwilio = null;
}

export type TwilioInput = {
  on: boolean;
  accountSid: string;
  authToken: string;
  smsFrom: string;
};

/** Save the keys typed in Settings. Empty Account SID = use the .env file again. */
export async function saveTwilioConfig(input: TwilioInput) {
  const value: Saved = input.accountSid
    ? {
        on: input.on,
        accountSid: input.accountSid,
        authTokenLocked: lockSecret(input.authToken),
        smsFrom: input.smsFrom,
      }
    : { on: input.on };
  await db.setting.upsert({ where: { key: ROW_KEY }, create: { key: ROW_KEY, value }, update: { value } });
  clearTwilioCache();
}
