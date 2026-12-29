import { getTwilioConfig, type TwilioConfig } from "./twilio-config";

// Talks to Twilio (the service that sends SMS).
// We use Twilio's web API directly, so no extra package is needed.
// The keys come from Settings > Messages (Twilio), or from the .env file (see twilio-config.ts).
// TWILIO_API_URL is only for tests (a fake Twilio). Leave it empty in real use.

export type SendResult =
  | { ok: true; sid: string; price: number | null; priceUnit: string | null }
  | { ok: false; error: string; code?: number };

function readyNow(c: TwilioConfig) {
  return !!(c.on && c.accountSid && c.authToken && c.smsFrom);
}

export async function twilioReady() {
  return readyNow(await getTwilioConfig());
}

export async function twilioSend(to: string, body: string): Promise<SendResult> {
  const c = await getTwilioConfig();
  const { accountSid: sid, authToken: token, smsFrom: from } = c;
  if (!c.on) return { ok: false, error: "SMS is turned off in Settings." };
  if (!sid || !token || !from) return { ok: false, error: "SMS is not set up." };
  const form = new URLSearchParams({ To: to, Body: body });
  form.set(from.startsWith("MG") ? "MessagingServiceSid" : "From", from);
  try {
    const res = await fetch(
      `${(process.env.TWILIO_API_URL || "https://api.twilio.com").replace(/\/$/, "")}/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form,
        signal: AbortSignal.timeout(15000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok)
      return {
        ok: false,
        error: String(data.message ?? `Twilio error ${res.status}`),
        code: Number(data.code) || undefined,
      };
    if (data.status === "failed" || data.status === "undelivered")
      return { ok: false, error: String(data.error_message ?? "Not delivered") };
    return {
      ok: true,
      sid: String(data.sid),
      price: data.price ? Math.abs(Number(data.price)) : null,
      priceUnit: (data.price_unit as string) ?? null,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error" };
  }
}
