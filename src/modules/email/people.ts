// Who gets an email: active workers with an email address, whose role may see it, and who did not turn it off.
import { db } from "@/lib/db";
import { toCurrentUser, type CurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { EMAIL_KINDS, type EmailKind } from "./kinds";
import { makeEmail, type Part } from "./look";
import { queueEmail } from "./queue";
import type { Mail } from "./smtp";

export type Person = { id: string; name: string; email: string; user: CurrentUser };

/** Everybody who gets this email. branchId = for a branch person, only the people of this branch. */
export async function peopleFor(kind: EmailKind, branchId?: string): Promise<Person[]> {
  const def = EMAIL_KINDS.find((k) => k.key === kind)!;
  const { pharmacy } = await getSettings();
  const rows = await db.user.findMany({
    where: { active: true, email: { not: null } },
    include: { roles: { orderBy: { name: "asc" } }, branch: true },
    orderBy: { name: "asc" },
  });
  return rows.flatMap((u) => {
    // The reports ask "who is asking?" and show only what this person may see. So we ask as this person.
    const user = toCurrentUser(u, pharmacy.timeZone);
    if (!u.email || !def.for(user)) return [];
    if (!def.always && u.emailOff.includes(kind)) return [];
    if (!user.allBranches && (!u.branchId || (branchId && u.branchId !== branchId))) return [];
    return [{ id: u.id, name: u.name, email: u.email, user }];
  });
}

const FOOT = {
  normal:
    'You get this email because of your role in the system. To stop it: open the menu with your name, then "My emails".',
  always: "This is a safety email. It is always on.",
  outside:
    "You get this email because the pharmacy typed your address in its system. To stop it, please tell the pharmacy.",
};

/** Makes the page in the look of the pharmacy. */
export async function makePage(
  title: string,
  parts: Part[],
  foot: keyof typeof FOOT,
  more: { over?: string; preview?: string } = {},
): Promise<Pick<Mail, "html" | "text">> {
  const s = await getSettings();
  return makeEmail({
    company: s.branding.name,
    color: s.branding.brandColor,
    logo: true,
    title,
    parts,
    foot: FOOT[foot],
    ...more,
  });
}

/** One email with the same words to each of these people. Gives how many are new. */
export async function tellPeople(
  people: Person[],
  e: { kind: EmailKind; key: string; subject: string; title: string; parts: Part[] },
) {
  if (!people.length) return 0;
  const always = EMAIL_KINDS.find((k) => k.key === e.kind)?.always;
  const page = await makePage(e.title, e.parts, always ? "always" : "normal");
  let n = 0;
  for (const p of people)
    if (
      await queueEmail({
        kind: e.kind,
        key: `${e.key}:${p.id}`,
        to: p.email,
        userId: p.id,
        subject: e.subject,
        ...page,
      })
    )
      n++;
  return n;
}
