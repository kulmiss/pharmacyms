import { z } from "zod";
import { route, body, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { getSettings, saveSetting } from "@/lib/settings";
import { sameText } from "@/lib/same-text";
import { BranchFields } from "@/modules/branches/rules";
import { SettingsSchema } from "@/modules/settings/rules";

// The setup page of a new pharmacy: name, country, money, tax, and the first branch. It works one time.
// Later, everything is changed in Settings and Branches.

const s = SettingsSchema.shape;
const Schema = z.object({
  branding: s.branding.unwrap().pick({ name: true, brandColor: true }),
  pharmacy: s.pharmacy.unwrap(),
  calendar: s.calendar.unwrap(),
  tax: s.tax.unwrap(),
  branch: BranchFields.pick({ name: true, address: true, phone: true }),
});

export const POST = route({ perm: "settings.manage", once: true }, async ({ req, user }) => {
  const data = await body(req, Schema);
  const now = await getSettings();
  if (now.pharmacy.setupDone) fail(409, "The setup is done already. You can change everything in Settings.");
  const branch = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('branch-name'))`;
    const same = await tx.branch.findFirst({ where: { name: sameText(data.branch.name) } });
    return same ?? tx.branch.create({ data: data.branch });
  });
  await saveSetting("branding", { ...now.branding, ...data.branding });
  await saveSetting("calendar", data.calendar);
  await saveSetting("tax", data.tax);
  await saveSetting("pharmacy", { ...data.pharmacy, setupDone: true }); // the last one: the page shows until all is saved
  await logActivity({
    user,
    action: "settings.setup",
    entity: "setting",
    entityId: "pharmacy",
    summary: `Set up ${data.branding.name} with the first branch ${branch.name}`,
    after: data,
    branchId: null,
  });
  return { ok: true };
});
