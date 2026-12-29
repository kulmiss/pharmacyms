// The alerts by email. Nothing here may stop the work of a person: an email that cannot be made is only written down.
import { createHash } from "crypto";
import type { Role } from "@prisma/client";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { newToken } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { deviceName } from "@/lib/device";
import { mergeRoles, needsTwoStepRole } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import type { Problem } from "@/modules/outside-alerts/problems";
import { emailReady, getEmailConfig } from "./config";
import { kindsFor } from "./kinds";
import { buttonTo, type Part } from "./look";
import { makePage, peopleFor, tellPeople } from "./people";
import { queueEmail } from "./queue";
import { openMailer } from "./smtp";

/** Runs next to the work of the person, who does not wait for it. */
const quietly = (what: string, job: () => Promise<unknown>) =>
  void (async () => {
    if (await emailReady()) await job();
  })().catch((e) => console.error(`Email about ${what} could not be made`, e));

/** The counted cash of a shift is not the same as in the system. */
export const emailMoneyDiff = (p: {
  shiftId: string;
  branchId: string;
  branchName: string;
  worker: string;
  counted: string;
  expected: string;
  diff: string;
  note: string;
}) =>
  quietly("a money difference", async () => {
    await tellPeople(await peopleFor("money_diff", p.branchId), {
      kind: "money_diff",
      key: `money_diff:${p.shiftId}`,
      subject: `Cash is not right at ${p.branchName}: ${p.diff}`,
      title: `Cash is not right at ${p.branchName}`,
      parts: [
        { kind: "text", text: `${p.worker} closed the shift. The counted cash is not the same as in the system.` },
        {
          kind: "facts",
          list: [
            ["Difference (minus = cash is missing)", p.diff],
            ["Counted", p.counted],
            ["In the system", p.expected],
            ...(p.note ? [["Note", p.note] as [string, string]] : []),
          ],
        },
        ...buttonTo("Open the shift", `/shifts?open=${p.shiftId}`),
      ],
    });
  });

const g = globalThis as unknown as { __pmsEmailAdmins?: string[] };

/** Read on every good check, so it is known when the database stops. */
export async function rememberAdmins() {
  if (await emailReady()) g.__pmsEmailAdmins = (await peopleFor("system")).map((p) => p.email);
}

/**
 * Something important does not work, or works again. Only for the super admin. dbOk = false: the list of emails is in
 * the database, so this one goes out straight away. Gives true when an email was sent or waits to be sent.
 */
export async function emailProblem(p: Pick<Problem, "key" | "title" | "help"> & { isFixed?: boolean }, dbOk: boolean) {
  if (!(await emailReady())) return false;
  const subject = p.isFixed ? `Fixed now: ${p.title}` : `Problem: ${p.title}`;
  const parts: Part[] = [
    { kind: "note", tone: p.isFixed ? "ok" : "danger", text: p.help },
    ...buttonTo("Open Watchdog", "/watchdog"),
  ];
  if (dbOk)
    return (
      (await tellPeople(await peopleFor("system"), {
        kind: "system",
        key: `system:${p.key}:${p.isFixed ? "fixed" : "problem"}:${Date.now()}`,
        subject,
        title: p.isFixed ? "It works again" : p.title,
        parts,
      })) > 0
    );
  const page = await makePage(p.title, parts, "always").catch(() => null);
  const mailer = openMailer(await getEmailConfig());
  let sent = false;
  try {
    for (const to of g.__pmsEmailAdmins ?? [])
      if (!(await mailer.send({ to, subject, html: page?.html ?? "", text: page?.text ?? `${p.title}\n${p.help}` })))
        sent = true;
  } finally {
    mailer.close();
  }
  return sent;
}

/** The job: a new version of the system is ready to install. One email for each version. */
export async function emailNewVersion() {
  if (!(await emailReady())) return "off";
  const { newVersion } = await import("@/modules/system/service");
  const v = await newVersion();
  if (!v) return "no new version";
  const n = await tellPeople(await peopleFor("version"), {
    kind: "version",
    key: `version:${v.id}`,
    subject: "A new version of the system is ready",
    title: "A new version is ready",
    parts: [
      ...(v.news.length ? [{ kind: "list" as const, title: "What is new", list: v.news }] : []),
      { kind: "text", text: "Open Update and backup in the system, and press Update now. A backup is made first." },
      ...buttonTo("Open Update and backup", "/system"),
    ],
  });
  return n ? `${n} told` : "already told";
}

const DEVICE_COOKIE = "pms_device";
const hashDevice = (t: string) => createHash("sha256").update(`device:${t}`).digest("hex");

/**
 * After a good login of an owner or super admin: is this browser new for this person? Then an email goes out.
 * A browser is known by its own cookie (a long random text), not by its name: every Chrome has the same name.
 * This never stops a login.
 */
export async function checkDevice(u: { id: string; roles: Role[] }, req: Request, ip: string) {
  if (!needsTwoStepRole(mergeRoles(u.roles)) || process.env.DEMO_MODE === "true") return;
  try {
    const agent = req.headers.get("user-agent") ?? "";
    const jar = await cookies();
    const old = jar.get(DEVICE_COOKIE)?.value;
    const token = old && /^[\w-]{43}$/.test(old) ? old : newToken();
    jar.set(DEVICE_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.APP_URL ?? "").startsWith("https://"),
      path: "/",
      maxAge: 400 * 24 * 60 * 60, // browsers keep a cookie 400 days at most
    });
    const tokenHash = hashDevice(token);
    const known = await db.knownDevice.updateMany({ where: { userId: u.id, tokenHash }, data: { lastAt: new Date() } });
    if (known.count) return;
    const { id } = await db.knownDevice.create({ data: { userId: u.id, tokenHash } });
    quietly("a new device", async () => {
      const me = (await peopleFor("login")).filter((p) => p.id === u.id);
      const { pharmacy, calendar } = await getSettings();
      const when = formatDate(new Date(), { timeZone: pharmacy.timeZone, calendar, time: true });
      await tellPeople(me, {
        kind: "login",
        key: `login:${id}`,
        subject: "New login to your account",
        title: "Someone logged in to your account from a new device",
        parts: [
          {
            kind: "facts",
            list: [
              ["Device", deviceName(agent)],
              ["When", when],
              ...(ip ? [["Internet address", ip] as [string, string]] : []),
            ],
          },
          { kind: "text", text: "Was it you? Then you do not need to do anything." },
          {
            kind: "note",
            tone: "warn",
            text: "Was it not you? Change your password now. Then open Workers, find your name, and press Log out of all devices.",
          },
        ],
      });
    });
  } catch (e) {
    console.error("The device could not be checked", e);
  }
}

/** The email address of a person is new or gone. The new address gets a hello (so you see that it works), the old one a goodbye. */
export const emailAddressChanged = (userId: string, before: string | null) =>
  quietly("a new address", async () => {
    const u = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true } });
    if (u.email === before) return;
    // Nobody can use this to write to many strangers.
    const recent = await db.emailLog.count({
      where: { kind: "ADDRESS", userId, createdAt: { gte: new Date(Date.now() - 36e5) } },
    });
    if (recent >= 6) return;
    const send = async (to: string, title: string, parts: Part[]) =>
      queueEmail({ kind: "ADDRESS", to, userId, subject: title, ...(await makePage(title, parts, "always")) });
    const kinds = kindsFor(mergeRoles(u.roles)).filter((k) => k.always || !u.emailOff.includes(k.key));
    if (u.email && u.active && kinds.length)
      await send(u.email, "This address now gets emails from the system", [
        { kind: "text", text: `Hello ${u.name}. From now on, these emails come here:` },
        { kind: "list", list: kinds.map((k) => k.label) },
        { kind: "text", text: 'You can change it in the system: open the menu with your name, then "My emails".' },
      ]);
    if (before)
      await send(before, "This address gets no more emails from the system", [
        { kind: "text", text: `The email address of ${u.name} was ${u.email ? "changed" : "removed"}.` },
        { kind: "note", tone: "warn", text: "Did you not ask for this? Please tell your pharmacy now." },
      ]);
  });

/** The owner typed the address of the accountant. */
export const emailAccountant = (to: string) =>
  quietly("the accountant", async () => {
    const title = "You will get the monthly money and tax report";
    await queueEmail({
      kind: "ADDRESS",
      to,
      subject: title,
      ...(await makePage(
        title,
        [{ kind: "text", text: "It comes on the first day of each month, with an Excel file and a PDF file." }],
        "outside",
      )),
    });
  });
