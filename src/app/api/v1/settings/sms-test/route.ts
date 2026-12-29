import { z } from "zod";
import { route, body, fail } from "@/lib/api";
import { getSettings } from "@/lib/settings";
import { logActivity } from "@/lib/activity";
import { sendNow } from "@/modules/messages/service";
import { fullPhone } from "@/modules/workers/service";

/** The super admin sends one SMS to see that the keys work. */
export const POST = route({ perm: "settings.manage" }, async ({ req, user }) => {
  if (!user.isSuperAdmin) fail(403, "Only the super admin can send a test.");
  const { to } = await body(req, z.object({ to: z.string().min(5, "Please type a phone number.").max(30) }));
  const { branding } = await getSettings();
  const r = await sendNow({
    to: await fullPhone(to),
    body: `${branding.name}: this is a test. SMS works.`,
    kind: "TEST",
  });
  await logActivity({
    user,
    action: "message.test",
    entity: "setting",
    entityId: "twilio",
    summary: "Sent a test SMS",
  });
  return r;
});
