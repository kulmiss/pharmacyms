// Small costs: money that goes out of the pharmacy, always with a reason. A wrong line is taken back, never deleted.
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { dayParam, fail } from "@/lib/api";
import { canSeeBranch, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { money } from "@/lib/limits";
import { formatMoney, roundTo } from "@/lib/money";
import { getSettings, moneyOf } from "@/lib/settings";
import { hasText } from "@/lib/same-text";
import { listBranch, workBranch } from "@/modules/stock/branch";
import { useBox } from "./cash";
import { countAgain } from "./shifts";

export const MoneyOutInput = z.object({
  kind: z.enum(["COST", "BANK"]).default("COST"),
  amount: money("The money").refine((n) => n > 0, "Please type how much."),
  reason: z.string().trim().min(3, "Please write what the money was for.").max(300, "300 letters at most."),
  branchId: z.string().nullish(),
  /** From which cash box. Empty = other money (the safe, the owner). */
  shiftId: z.string().nullish(),
});

export async function addMoneyOut(user: CurrentUser, data: z.output<typeof MoneyOutInput>) {
  const s = await getSettings();
  if (roundTo(data.amount, s.pharmacy.decimals) !== data.amount)
    fail(400, "The money has too many numbers after the dot.", "amount");
  const branch = await workBranch(user, data.branchId);
  const row = await db.$transaction(async (tx) => {
    const shift = data.shiftId ? await useBox(tx, user, data.shiftId, branch) : null;
    return tx.moneyOut.create({
      data: {
        branchId: branch,
        shiftId: shift?.id,
        kind: data.kind,
        amount: data.amount,
        reason: data.reason,
        userId: user.id,
        userName: user.name,
      },
    });
  });
  await logActivity({
    user,
    action: "money_out.add",
    entity: "money_out",
    entityId: row.id,
    branchId: branch,
    summary: `${data.kind === "BANK" ? "Took to the bank" : "Money out"}: ${formatMoney(data.amount, moneyOf(s))}. ${data.reason}`,
  });
  return { id: row.id };
}

export async function removeMoneyOut(user: CurrentUser, id: string, why: string) {
  const m = await db.moneyOut.findUniqueOrThrow({ where: { id } });
  if (!canSeeBranch(user, m.branchId)) fail(404, "This line does not exist.");
  await db.$transaction(async (tx) => {
    if (m.shiftId) await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${m.shiftId} FOR UPDATE`;
    const done = await tx.moneyOut.updateMany({
      where: { id, removedAt: null },
      data: { removedAt: new Date(), removedBy: user.name, removedWhy: why },
    });
    if (!done.count) fail(409, "Someone took this back already.");
    if (m.shiftId) await countAgain(tx, m.shiftId);
  });
  await logActivity({
    user,
    action: "money_out.remove",
    entity: "money_out",
    entityId: id,
    branchId: m.branchId,
    summary: `Took back money out of ${formatMoney(m.amount, moneyOf(await getSettings()))} (${m.reason}): ${why}`,
  });
}

export function moneyOutWhere(user: CurrentUser, q: URLSearchParams): Prisma.MoneyOutWhereInput {
  const branchId = listBranch(user, q.get("branchId"));
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  const search = q.get("q")?.trim();
  const has = hasText(search);
  return {
    ...(branchId ? { branchId } : {}),
    ...(from || to ? { at: { gte: from, lte: to } } : {}),
    ...(["COST", "BANK"].includes(q.get("kind") ?? "") ? { kind: q.get("kind")! } : {}),
    ...(q.get("shiftId") ? { shiftId: q.get("shiftId")! } : {}),
    ...(search ? { OR: [{ reason: has }, { userName: has }] } : {}),
  };
}
