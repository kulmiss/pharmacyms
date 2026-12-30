import { isDeepStrictEqual } from "node:util";
import { route, body, fail } from "@/lib/api";
import { getSettings, saveSetting, DEFAULT_SETTINGS, type SettingKey } from "@/lib/settings";
import { telegramReady } from "@/modules/outside-alerts/telegram";
import { backupStatus } from "@/lib/backup";
import { emailReady } from "@/modules/email/config";
import { priceTooFine } from "@/modules/settings/money-change";
import { SettingsSchema } from "@/modules/settings/rules";
import { emailAccountant } from "@/modules/email/alerts";
import { logActivity } from "@/lib/activity";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { settingName } from "@/lib/activity-names";

export const GET = route({ perm: ["settings.manage", "tax.manage"] }, async () => ({
  settings: await getSettings(),
  defaults: DEFAULT_SETTINGS,
  telegramReady: await telegramReady(),
  emailReady: await emailReady(),
  // The backup files have a password. null = no backup box here.
  backupLocked: await backupStatus().then((b) => (b.state === "unknown" ? null : b.locked)),
}));

// Settings only the super admin can change, and what the others read when they try.
const SUPER_ADMIN_ONLY: Partial<Record<SettingKey, string>> = {
  loginLimits: "Only the super admin can change the login safety numbers.",
};

export const PATCH = route({ perm: ["settings.manage", "tax.manage"] }, async ({ req, user }) => {
  const data = await body(req, SettingsSchema);
  const before = await getSettings();
  // The tax has its own right ("tax.manage"), so a role can have it without the other settings, or the other way round.
  for (const k of Object.keys(data)) {
    const perm = k === "tax" ? "tax.manage" : "settings.manage";
    if (data[k as keyof typeof data] !== undefined && !can(user, perm))
      if (!isDeepStrictEqual(data[k as keyof typeof data], before[k as SettingKey]))
        fail(
          403,
          k === "tax" ? "You are not allowed to change the tax." : "You are not allowed to change the settings.",
        );
  }
  // The old sales are in the old kind of money. With another one, all reports would add up different things.
  const [was, now] = [before.pharmacy, data.pharmacy];
  if (now && (now.currency !== was.currency || now.decimals !== was.decimals) && (await db.sale.count({ take: 1 })))
    fail(409, "There are sales already, so the kind of money cannot change any more.", "currency");
  if (now && now.decimals < was.decimals) {
    const stop = await priceTooFine(db, now.decimals);
    if (stop) fail(409, stop, "decimals");
  }
  // The page never leaves out a saved name, it only turns it off. So a missing name was added by someone else while this
  // page was open. It stays as it is. Before, it was turned off, and the workers could not pick it any more.
  if (data.payments)
    for (const kind of ["mobile", "bank"] as const) {
      const list = data.payments[kind];
      list.push(...before.payments[kind].filter((p) => !list.some((x) => x.id === p.id)));
      const same = new Set(list.map((p) => p.name.toLowerCase())).size < list.length;
      if (same || list.length > 20) fail(409, "Someone else changed these names just now. Please open the page again.");
    }
  // A page that was open since before an update does not know every message. Those texts stay as they are.
  if (data.messageTexts) data.messageTexts = { ...before.messageTexts, ...data.messageTexts };
  for (const [k, message] of Object.entries(SUPER_ADMIN_ONLY))
    if (
      data[k as keyof typeof data] !== undefined &&
      !isDeepStrictEqual(data[k as keyof typeof data], before[k as SettingKey]) &&
      !user.isSuperAdmin
    )
      fail(403, message);
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    const key = k as SettingKey;
    // The database does not keep the order of the words in a setting, so the texts cannot be compared.
    if (isDeepStrictEqual(before[key], v)) continue;
    await saveSetting(key, v as never);
    await logActivity({
      user,
      action: "settings.update",
      entity: "setting",
      entityId: key,
      summary: `Changed setting: ${settingName(key)}`,
      before: before[key],
      after: v,
      branchId: null,
    });
    if (key === "accountantEmail" && v) emailAccountant(v as string);
  }
  return { settings: await getSettings() };
});
