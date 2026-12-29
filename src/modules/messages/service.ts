import { db } from "@/lib/db";
import { isOn } from "@/lib/features";
import { getSettings } from "@/lib/settings";
import { twilioSend, twilioReady } from "./twilio";
import { getTwilioConfig } from "./twilio-config";

// SMS are used for one thing: the code to set a new password (and a test from the super admin).
// Each one is sent one time only. A code must not come after it stopped working (15 minutes):
// the person presses "Send the code again".

/** Send now and wait. false = it was not sent. Every try is in the list (MessageLog), without a second try. */
export async function sendNow(m: {
  to: string;
  body: string;
  kind: "RESET_CODE" | "TEST";
  branchId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  if (!(await isOn("messages"))) return { ok: false, error: "SMS is turned off." };
  if (!(await getTwilioConfig()).on) return { ok: false, error: "SMS is turned off in Settings." };
  if (!(await twilioReady())) return { ok: false, error: "SMS is not set up yet." };
  // The code itself is never kept: people who can read the database must not see it.
  const body = m.kind === "RESET_CODE" ? "(password code)" : m.body.slice(0, 480).toWellFormed();
  const row = await db.messageLog.create({
    data: {
      to: m.to,
      body,
      kind: m.kind,
      branchId: m.branchId ?? null,
      status: "SENDING",
      sendingAt: new Date(),
      tries: 1,
    },
  });
  const r = await twilioSend(m.to, m.body);
  await db.messageLog.update({
    where: { id: row.id },
    data: r.ok
      ? {
          status: "SENT",
          channel: "SMS",
          providerId: r.sid,
          sentAt: new Date(),
          cost: r.price ?? (await getSettings()).smsCost,
          costCurrency: r.priceUnit ?? "USD",
        }
      : { status: "FAILED", error: r.error.slice(0, 500) },
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/** Fill in a message text, e.g. "Your code is {code}" -> "Your code is 482130" */
export function fillText(t: string, v: Record<string, string>) {
  // Only the words we give are filled in. Other words (also {constructor}) become empty.
  return t
    .replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(v, k) ? String(v[k] ?? "") : ""))
    .replace(/\s+/g, " ")
    .trim();
}
