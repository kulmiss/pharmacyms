import { randomInt } from "crypto";
import { db } from "@/lib/db";
import { cleanPhone, normalizePhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { hashToken } from "@/lib/auth";

/** Find a worker by the phone they typed (with or without country code). */
export async function findUserByPhone(input: string) {
  const p = cleanPhone(input);
  const tries = new Set<string>();
  if (p.startsWith("+")) tries.add(p);
  else if (p.startsWith("00")) tries.add("+" + p.slice(2));
  const { pharmacy } = await getSettings();
  if (pharmacy.phoneCode) {
    const n = normalizePhone(p, pharmacy);
    if (n) tries.add(n);
  }
  if (!p.startsWith("+")) tries.add("+" + p);
  return db.user.findFirst({ where: { phone: { in: [...tries] } }, include: { roles: true } });
}

export function makeResetCode() {
  return String(randomInt(100000, 999999));
}

export function hashCode(code: string) {
  return hashToken("reset:" + code);
}
