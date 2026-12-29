// Take medicine back from a customer. The products do not go back on sale by themselves: they wait, and a person with
// the right decides. A sale that was a mistake is cancelled: then the products never left.
import { z } from "zod";
import type { Prisma, Sale } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, canSeeBranch, toCurrentUser, type CurrentUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { addAlert } from "@/lib/alerts";
import { tellOwner } from "@/modules/outside-alerts/tell";
import { isExpired } from "@/lib/batches";
import { dayKey, localDayStart } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatMoney, roundTo } from "@/lib/money";
import { moneyBack, partOf, type Paid } from "@/lib/sale";
import { getSettings, moneyOf } from "@/lib/settings";
import { formatStock } from "@/lib/units";
import { lockStock, moveStock, type Tx } from "@/modules/stock/move";
import { dayOf, wholeNumber } from "@/modules/stock/rules";
import { approversOf, checkPin } from "./approvals";
import { openBoxes, useBox } from "./cash";
import { noCancel } from "./rules";

const why = z.string().trim().min(3, "Please write why.").max(300, "The reason is too long (300 letters max).");
const approval = z.object({ id: z.string().max(60), pin: z.string().max(8) }).nullish();
export const ReturnInput = z.object({
  reason: why,
  lines: z
    .array(z.object({ lineId: z.string(), qty: wholeNumber("The number") }))
    .min(1, "Please type how many came back.")
    .max(300),
  /** true = everything in cash. false = the same way as the customer paid. */
  cash: z.boolean().default(false),
  shiftId: z.string().nullish(),
  approval,
});
export const CancelInput = z.object({ reason: why, approval });

/** Somebody with the right says yes. This can be the worker, or a manager who types the PIN at the same computer. */
async function yesFrom(user: CurrentUser, branchId: string, a: z.output<typeof approval>, right: string) {
  if (can(user, right)) return { id: user.id, name: user.name };
  if (!a) return fail(403, "A manager must say yes. Please pick the manager and type the PIN.", "pin");
  const u = await db.user.findUnique({ where: { id: a.id }, include: { roles: true, branch: true } });
  const boss = u && toCurrentUser(u, user.timeZone);
  if (!u?.active || !boss || !can(boss, right) || !canSeeBranch(boss, branchId))
    return fail(403, "This person cannot say yes to this.");
  await checkPin(user, u, a.pin);
  return { id: boss.id, name: boss.name };
}

async function saleFor(user: CurrentUser, id: string) {
  const s = await db.sale.findUniqueOrThrow({ where: { id } });
  if (!canSeeBranch(user, s.branchId)) fail(404, "This sale does not exist.");
  if (!can(user, "sales.view") && s.userId !== user.id) fail(403, "You can only see your own sales.");
  return s;
}

/** Why this sale cannot come back. null = it can. */
async function noReturn(user: CurrentUser, s: Sale) {
  if (s.status !== "DONE") return "This sale is cancelled.";
  const { returnDays, pharmacy } = await getSettings();
  // Whole days: a sale of Monday, 1 day = until the end of Tuesday.
  const [day, today] = [s.at, new Date()].map((d) => Date.parse(dayKey(d, pharmacy.timeZone)));
  if ((today - day) / 86_400_000 > returnDays)
    return returnDays
      ? `This sale is too old. A customer can bring medicine back ${returnDays} ${returnDays === 1 ? "day" : "days"} at most.`
      : "A customer can bring medicine back only on the same day.";
  return null;
}

const withBack = {
  lines: { orderBy: { pos: "asc" }, include: { batches: { orderBy: { id: "asc" } }, returned: true } },
  payments: { orderBy: { id: "asc" } },
  returns: { orderBy: { at: "asc" } },
} satisfies Prisma.SaleInclude;
const backOf = (l: { returned: { baseQty: number }[] }) => l.returned.reduce((n, r) => n + r.baseQty, 0);
const paidOf = (s: Prisma.SaleGetPayload<{ include: typeof withBack }>) => ({
  paid: s.payments.map((p) => ({ kind: p.kind, placeId: p.placeId, name: p.name, amount: Number(p.amount) })),
  back: s.returns.flatMap((r) => r.payments as Paid[]),
});

/** Everything the window "Take back" needs. */
export async function returnInfo(user: CurrentUser, id: string) {
  const seen = await saleFor(user, id);
  const s = await db.sale.findUniqueOrThrow({ where: { id }, include: withBack });
  const units = await db.productUnit.findMany({ where: { productId: { in: s.lines.map((l) => l.productId) } } });
  const all = await approversOf(s.branchId);
  return {
    stop: await noReturn(user, seen),
    lines: s.lines.map((l) => ({
      id: l.id,
      name: l.name,
      baseQty: l.baseQty,
      back: backOf(l),
      total: Number(l.total),
      // A strip can come back as a strip or as pills, never as a box.
      units: [
        { name: l.unitName, size: l.unitSize },
        ...units
          .filter((u) => u.productId === l.productId && u.size < l.unitSize)
          .sort((a, b) => b.size - a.size)
          .map((u) => ({ name: u.name, size: u.size })),
      ],
    })),
    ...paidOf(s),
    needYes: !can(user, "approvals.give"),
    approvers: all.filter((a) => a.id !== user.id).map(({ id, name }) => ({ id, name })),
    boxes: await openBoxes(user, s.branchId),
  };
}

export async function takeBack(user: CurrentUser, saleId: string, data: z.output<typeof ReturnInput>) {
  const seen = await saleFor(user, saleId);
  const stop = await noReturn(user, seen);
  if (stop) fail(409, stop);
  if (new Set(data.lines.map((l) => l.lineId)).size < data.lines.length) fail(400, "A line is there two times.");
  const settings = await getSettings();
  const { decimals } = settings.pharmacy;
  const yes = await yesFrom(user, seen.branchId, data.approval, "approvals.give");
  const ret = await db.$transaction(async (tx) => {
    // Two workers take the same thing back: the second one waits here and sees what is left.
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} FOR UPDATE`;
    const s = await tx.sale.findUniqueOrThrow({ where: { id: saleId }, include: withBack });
    if (s.status !== "DONE") fail(409, "This sale is cancelled.");
    const lines = data.lines.map((d) => {
      const l = s.lines.find((x) => x.id === d.lineId) ?? fail(400, "This product is not in the sale.");
      const before = backOf(l);
      if (d.qty > l.baseQty - before)
        fail(409, `${l.name}: more than the customer bought${before ? " (some came back already)" : ""}.`);
      const part = (whole: unknown, n = decimals) => partOf(Number(whole), l.baseQty, before, d.qty, n);
      return {
        lineId: l.id,
        productId: l.productId,
        baseQty: d.qty,
        amount: part(l.total),
        tax: part(l.tax),
        cost: part(l.cost, 6),
        batches: batchesBack(l, d.qty),
      };
    });
    const sum = (k: "amount" | "tax" | "cost") =>
      roundTo(
        lines.reduce((n, l) => n + l[k], 0),
        k === "cost" ? 6 : decimals,
      );
    const { paid, back } = paidOf(s);
    const payments = moneyBack(paid, back, sum("amount"), data.cash, decimals);
    const cash = payments.some((p) => p.kind === "CASH");
    if (cash && !data.shiftId) fail(400, "Please pick the cash box that the money comes from.", "shiftId");
    const shift = cash ? await useBox(tx, user, data.shiftId!, s.branchId) : null;
    return tx.saleReturn.create({
      data: {
        saleId: s.id,
        branchId: s.branchId,
        shiftId: shift?.id,
        userId: user.id,
        userName: user.name,
        approvedId: yes.id,
        approvedName: yes.name,
        reason: data.reason,
        total: sum("amount"),
        tax: sum("tax"),
        cost: sum("cost"),
        payments,
        lines: { create: lines },
      },
    });
  });
  await logActivity({
    user,
    action: "return.create",
    entity: "sale",
    entityId: saleId,
    branchId: seen.branchId,
    summary: `Return ${ret.number}: took back ${formatMoney(ret.total, moneyOf(settings))} of sale ${seen.number}. ${yes.name} said yes. Why: ${data.reason}`,
  });
  await tellMany(user, seen.branchId, settings.manyReturns, settings.pharmacy.timeZone);
  return { id: ret.id, number: ret.number };
}

/** From which batches: the last one that was sold comes back first. */
function batchesBack(
  l: { batches: { batchId: string; qty: number }[]; returned: { batches: Prisma.JsonValue }[] },
  qty: number,
) {
  const gone = new Map<string, number>();
  for (const r of l.returned)
    for (const b of r.batches as { batchId: string; qty: number }[])
      gone.set(b.batchId, (gone.get(b.batchId) ?? 0) + b.qty);
  const out: { batchId: string; qty: number }[] = [];
  let left = qty;
  for (const b of [...l.batches].reverse()) {
    const used = Math.min(b.qty, gone.get(b.batchId) ?? 0);
    gone.set(b.batchId, (gone.get(b.batchId) ?? 0) - used);
    const n = Math.min(left, b.qty - used);
    if (n > 0) out.push({ batchId: b.batchId, qty: n });
    left -= n;
  }
  return out;
}

async function tellMany(user: CurrentUser, branchId: string, many: number, timeZone: string) {
  const today = dayKey(new Date(), timeZone);
  const n = await db.saleReturn.count({ where: { userId: user.id, at: { gte: localDayStart(today, timeZone) } } });
  if (n < many) return;
  await tellOwner({
    type: "many_returns",
    level: "warn",
    title: `Many returns: ${user.name} took medicine back ${n} times today`,
    body: "Please look at the list of returns.",
    link: "/returns",
    branchId,
    permission: "shifts.view",
    key: `returns|${user.id}|${today}`,
    onceHours: 36,
  });
}

/** The product that came back: on sale again, or thrown away. */
export async function decide(user: CurrentUser, lineId: string, state: "BACK" | "GONE") {
  const l = await db.saleReturnLine.findUniqueOrThrow({ where: { id: lineId }, include: { ret: true, line: true } });
  if (!canSeeBranch(user, l.ret.branchId)) fail(404, "This return does not exist.");
  const units = await db.productUnit.findMany({ where: { productId: l.productId } });
  await db.$transaction(async (tx) => {
    const done = await tx.saleReturnLine.updateMany({
      where: { id: lineId, state: "WAITING" },
      data: { state, decidedAt: new Date(), decidedName: user.name },
    });
    if (!done.count) fail(409, "Someone decided this already.");
    if (state === "GONE") return;
    await lockStock(tx, l.ret.branchId, [l.productId]);
    const list = l.batches as { batchId: string; qty: number }[];
    const batches = await tx.batch.findMany({ where: { id: { in: list.map((b) => b.batchId) } } });
    const today = dayKey(new Date(), user.timeZone);
    if (batches.some((b) => isExpired(dayOf(b.expiry), today)))
      fail(409, "This product is expired. It cannot go back on sale.");
    await moveStock(
      tx,
      { branchId: l.ret.branchId, user, kind: "RETURN", refId: l.ret.saleId, reason: `Return ${l.ret.number}` },
      list.map((b) => ({ ...b, productId: l.productId, cost: batches.find((x) => x.id === b.batchId)!.cost })),
    );
  });
  await logActivity({
    user,
    action: state === "BACK" ? "return.back" : "return.gone",
    entity: "sale",
    entityId: l.ret.saleId,
    branchId: l.ret.branchId,
    summary: `Return ${l.ret.number}: ${formatStock(l.baseQty, units)} ${l.line.name} ${state === "BACK" ? "is on sale again" : "is thrown away"}`,
  });
}

/** The sale was a mistake: the products go back in the stock, and the money out of the shift. Never deleted. */
export async function cancelSale(user: CurrentUser, id: string, data: z.output<typeof CancelInput>) {
  const seen = await saleFor(user, id);
  const yes = await yesFrom(user, seen.branchId, data.approval, "sales.cancel");
  await db.$transaction(
    async (tx: Tx) => {
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${id} FOR UPDATE`;
      const s = await tx.sale.findUniqueOrThrow({ where: { id }, include: withBack });
      await lockStock(
        tx,
        s.branchId,
        s.lines.map((l) => l.productId),
      );
      await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${s.shiftId} FOR UPDATE`;
      const shift = await tx.shift.findUniqueOrThrow({ where: { id: s.shiftId } });
      const stop = noCancel({ status: s.status, returns: s.returns.length, shiftClosed: !!shift.closedAt });
      if (stop) fail(409, stop);
      await tx.sale.update({
        where: { id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: yes.name, cancelReason: data.reason },
      });
      await moveStock(
        tx,
        { branchId: s.branchId, user, kind: "CANCEL", refId: s.id, reason: `${s.number}: ${data.reason}` },
        s.lines.flatMap((l) =>
          l.batches.map((b) => ({ batchId: b.batchId, productId: l.productId, qty: b.qty, cost: b.cost })),
        ),
      );
    },
    { timeout: 30_000 },
  );
  const money = moneyOf(await getSettings());
  await logActivity({
    user,
    action: "sale.cancel",
    entity: "sale",
    entityId: id,
    branchId: seen.branchId,
    summary: `Cancelled sale ${seen.number} (${formatMoney(seen.total, money)}). ${yes.name} said yes. Why: ${data.reason}`,
  });
  await addAlert({
    type: "sale_cancelled",
    level: "warn",
    title: `Sale cancelled: ${seen.number}, ${formatMoney(seen.total, money)}`,
    body: `${yes.name} cancelled it. Why: ${data.reason}`,
    link: `/sales/${id}`,
    branchId: seen.branchId,
    permission: "shifts.view",
    key: `cancel|${id}`,
  });
}
