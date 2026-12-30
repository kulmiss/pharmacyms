// What may be saved in Settings. Every rule has an easy message.
import { z } from "zod";
import { DATE_STYLES, type Calendar } from "@/lib/dates";
import { KNOWN_COUNTRIES } from "@/lib/countries";
import { LOGIN_LIMITS_RANGE as R } from "@/lib/login-guard";
import { isOurFile } from "@/lib/storage";
import { emailAddress } from "@/modules/email/rules";

// The logo and the login picture must be files uploaded to our own system (the "branding" folder).
// Before, any link was saved: a link to another website was then loaded on the login page, the public
// pages and every receipt, so that website could see every visitor.
const brandPicture = (what: string) =>
  z
    .string()
    .max(500)
    .refine(
      (u) => u === "" || ((u.startsWith("/api/v1/files/branding/") || !u.startsWith("/")) && isOurFile(u)),
      `${what}: please upload the picture here. A link to another website is not allowed.`,
    );
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must look like #2563eb.");
// A message is sent as SMS. A long text costs many SMS, so we keep it short.
const msgText = z
  .string()
  .trim()
  .min(5, "A message must have at least 5 letters.")
  .max(500, "A message can have 500 letters at most.");

const whole = (name: string, min: number, max: number) =>
  z
    .number({ error: `${name}: please type a number.` })
    .int(`${name}: please type a whole number.`)
    .min(min, `${name}: ${min} or more.`)
    .max(max, `${name}: ${max} or less.`);

function isTimeZone(tz: string) {
  try {
    return !!new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    return false;
  }
}

/** The names of the mobile money services or banks that this pharmacy uses. */
const places = (what: string) =>
  z
    .array(
      z.object({
        id: z.string().regex(/^[\w-]{1,40}$/),
        name: z
          .string()
          .trim()
          .min(1, `Please type the name of the ${what}.`)
          .max(40, `Name of the ${what}: 40 letters max.`),
        on: z.boolean(),
      }),
    )
    .max(20, `You can have 20 names of a ${what} at most.`)
    .refine(
      (l) => new Set(l.map((p) => p.name.toLowerCase())).size === l.length,
      `Two names of a ${what} are the same.`,
    )
    .refine(
      (l) => new Set(l.map((p) => p.id)).size === l.length,
      "Two lines have the same id. Please open the page again.",
    );

export const SettingsSchema = z.object({
  branding: z
    .object({
      name: z.string().trim().min(1, "Please type the name of the pharmacy. It can not be empty.").max(40),
      slogan: z.string().max(80),
      logoUrl: brandPicture("Logo"),
      loginImageUrl: brandPicture("Login picture"),
      brandColor: color,
    })
    .optional(),
  pharmacy: z
    .object({
      setupDone: z.boolean(),
      country: z.string().refine((c) => KNOWN_COUNTRIES.some((k) => k.code === c), "Please pick your country."),
      currency: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{3}$/, "The kind of money has 3 letters, like USD."),
      decimals: whole("Numbers after the dot", 0, 3),
      timeZone: z.string().refine(isTimeZone, "Please pick a time zone."),
      phoneCode: z
        .string()
        .trim()
        .regex(/^\+[1-9]\d{0,3}$/, "The phone code starts with +, like +1."),
      phoneLength: whole("Numbers in a phone", 4, 14),
      phoneLengthMax: whole("Numbers in a phone, at most", 4, 14).nullable(),
    })
    .refine((p) => p.phoneLengthMax === null || p.phoneLengthMax >= p.phoneLength, {
      message: "Numbers in a phone: the second number must be bigger.",
      path: ["phoneLengthMax"],
    })
    .optional(),
  tax: z
    .object({
      on: z.boolean(),
      name: z.string().trim().min(1, "Please type the name of the tax.").max(20, "Tax name: 20 letters max."),
      percent: z
        .number({ error: "Tax percent: please type a number, like 10." })
        .min(0, "Tax percent: 0 or more.")
        .max(100, "Tax percent: 100 or less.")
        .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Tax percent: 2 numbers after the dot at most."),
      number: z.string().trim().max(40, "Tax number: 40 letters and numbers max."),
      inside: z.boolean(),
    })
    .refine((t) => !t.on || t.percent > 0, {
      message: "Please type the tax percent before you turn the tax on.",
      path: ["percent"],
    })
    .optional(),
  receipt: z
    .object({
      paper: z.union([z.literal(80), z.literal(58)]),
      top: z.string().trim().max(200, "Text at the top: 200 letters max."),
      bottom: z.string().trim().max(300, "Text at the bottom: 300 letters max."),
      showLogo: z.boolean(),
      showWorker: z.boolean(),
    })
    .optional(),
  payments: z.object({ mobile: places("mobile money service"), bank: places("bank") }).optional(),
  scanner: z.boolean().optional(),
  blockExpired: z.boolean().optional(),
  expiryDays: z
    .array(whole("Days to warn before expiry", 1, 730))
    .length(3, "Please type 3 numbers of days.")
    .refine((d) => d[0] < d[1] && d[1] < d[2], "Days to warn before expiry: start with the smallest, like 30, 60, 90.")
    .optional(),
  returnDays: whole("Days to bring medicine back", 0, 365).optional(),
  offlineDays: whole("Days to sell without internet", 1, 30).optional(),
  bigDiscount: whole("Big discount alert", 1, 100).optional(),
  manyReturns: whole("Many returns alert", 1, 1000).optional(),
  messageTexts: z
    .object({ resetCode: msgText.includes("{code}", { message: "The reset message must have {code} in it." }) })
    .optional(),
  dailySummary: z
    .object({
      on: z.boolean(),
      hour: z
        .number({ error: "Daily summary: please pick the hour." })
        .int("Daily summary: please pick a whole hour.")
        .min(0, "Daily summary: the hour is from 0 to 23.")
        .max(23, "Daily summary: the hour is from 0 to 23."),
    })
    .optional(),
  backupOnTelegram: z.object({ message: z.boolean(), file: z.boolean() }).optional(),
  watchOnTelegram: z.boolean().optional(),
  accountantEmail: emailAddress.optional(),
  idleLogoutMinutes: z
    .number({ error: "Auto logout: please type a number of minutes. Type 0 for never." })
    .int("Auto logout: please type a whole number of minutes.")
    .min(0, "Auto logout: 0 or more minutes. Type 0 for never.")
    .max(24 * 60, "Auto logout: 1440 minutes (1 day) or less.")
    .optional(),
  calendar: z.enum(DATE_STYLES.map((d) => d.key) as [Calendar, ...Calendar[]]).optional(),
  messageCost: z
    .record(z.string(), z.number({ error: "Message price: please type a number." }).min(0, "Message price: 0 or more."))
    .optional(),
  loginLimits: z
    .object({
      wrongPasswords: z
        .number({ error: "Wrong passwords: please type a number." })
        .int("Please type a whole number.")
        .min(R.wrongPasswords.min, `Wrong passwords: ${R.wrongPasswords.min} or more.`)
        .max(R.wrongPasswords.max, `Wrong passwords: ${R.wrongPasswords.max} or less.`),
      lockMinutes: z
        .number({ error: "Wait time: please type a number." })
        .int("Please type a whole number.")
        .min(R.lockMinutes.min, `Wait time: ${R.lockMinutes.min} minutes or more.`)
        .max(R.lockMinutes.max, `Wait time: ${R.lockMinutes.max} minutes (1 day) or less.`),
    })
    .optional(),
});
