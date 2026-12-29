// Cashier shifts: the money in the drawer at the start, and what must be in it at the end.
import type { Register } from "@prisma/client";
import { fail } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { emailMoneyDiff } from "@/modules/email/alerts";
import { tellOwner } from "@/modules/outside-alerts/tell";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { formatMoney, roundTo } from "@/lib/money";
import { getSettings, moneyOf } from "@/lib/settings";
import type { Tx } from "@/modules/stock/move";
import type { z } from "zod";
import type { CloseShiftInput, OpenShiftInput } from "./rules";

/** The time of the computer, but never in the future (a wrong clock). */
export const saneTime = (at: string) => new Date(Math.min(Date.parse(at), Date.now()));

export async function openShift(reg: Register, worker: CurrentUser, data: z.output<typeof OpenShiftInput>) {
  const old = await db.shift.findUnique({ where: { id: data.id } });
  if (old) {
    if (old.registerId !== reg.id) fail(409, "This shift belongs to another computer.");
    return old;
  }
  const shift = await db.shift.create({
    data: {
      id: data.id,
      branchId: reg.branchId,
      registerId: reg.id,
      userId: worker.id,
      userName: worker.name,
      openedAt: saneTime(data.at),
      openCash: data.openCash,
    },
  });
  await logActivity({
    user: worker,
    action: "shift.open",
    entity: "shift",
    entityId: shift.id,
    branchId: reg.branchId,
    summary: `Opened a shift on computer ${reg.letter}`,
  });
  return shift;
}

/** The cash that must be in the drawer: at the start, plus cash sales, minus cash that went out. */
export async function expectedCash(tx: Tx | typeof db, shiftId: string) {
  const [r] = await tx.$queryRaw<{ cash: unknown; sold: unknown; returned: unknown; out: unknown; paid: unknown }[]>`
    SELECT s."openCash" AS cash,
      (SELECT coalesce(sum(p.amount), 0) FROM "SalePayment" p JOIN "Sale" x ON x.id = p."saleId"
        WHERE x."shiftId" = s.id AND x.status = 'DONE' AND p.kind = 'CASH') AS sold,
      (SELECT coalesce(sum((p->>'amount')::numeric), 0) FROM "SaleReturn" r, jsonb_array_elements(r.payments) p
        WHERE r."shiftId" = s.id AND p->>'kind' = 'CASH') AS returned,
      (SELECT coalesce(sum(m.amount), 0) FROM "MoneyOut" m WHERE m."shiftId" = s.id AND m."removedAt" IS NULL) AS out,
      (SELECT coalesce(sum(b.amount), 0) FROM "SupplierPayment" b
        WHERE b."shiftId" = s.id AND b."removedAt" IS NULL AND b.kind = 'CASH') AS paid
    FROM "Shift" s WHERE s.id = ${shiftId}`;
  const n = (v: unknown) => Number(v ?? 0);
  return {
    open: n(r?.cash),
    sold: n(r?.sold),
    returned: n(r?.returned),
    out: n(r?.out),
    /** Cash for suppliers. */
    paid: n(r?.paid),
    expected: roundTo(n(r?.cash) + n(r?.sold) - n(r?.returned) - n(r?.out) - n(r?.paid), 3),
  };
}

/** A closed shift changed (a sale came late, or was cancelled): count the difference again. */
export async function countAgain(tx: Tx, shiftId: string) {
  const s = await tx.shift.findUnique({ where: { id: shiftId } });
  if (!s?.closedAt || s.countedCash === null) return;
  const { expected } = await expectedCash(tx, shiftId);
  await tx.shift.update({
    where: { id: shiftId },
    data: { expectedCash: expected, difference: roundTo(Number(s.countedCash) - expected, 3) },
  });
}

export async function closeShift(reg: Register, worker: CurrentUser, data: z.output<typeof CloseShiftInput>) {
  const s = await db.shift.findUnique({ where: { id: data.id } });
  if (!s || s.registerId !== reg.id) return fail(404, "This shift does not exist.");
  if (s.closedAt) return s; // sent two times
  const closed = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${s.id} FOR UPDATE`;
    const { expected } = await expectedCash(tx, s.id);
    const done = await tx.shift.updateMany({
      where: { id: s.id, closedAt: null },
      data: {
        closedAt: saneTime(data.at),
        closedName: worker.name,
        countedCash: data.countedCash,
        expectedCash: expected,
        difference: roundTo(data.countedCash - expected, 3),
        note: data.note,
      },
    });
    return { first: done.count > 0, shift: await tx.shift.findUniqueOrThrow({ where: { id: s.id } }) };
  });
  if (closed.first) {
    const diff = Number(closed.shift.difference);
    const money = moneyOf(await getSettings());
    if (diff) {
      const branch = await db.branch.findUnique({ where: { id: s.branchId }, select: { name: true } });
      emailMoneyDiff({
        shiftId: s.id,
        branchId: s.branchId,
        branchName: branch?.name ?? "",
        worker: s.userName,
        counted: formatMoney(closed.shift.countedCash, money),
        expected: formatMoney(closed.shift.expectedCash, money),
        diff: formatMoney(diff, money),
        note: closed.shift.note,
      });
      await tellOwner({
        type: "shift_diff",
        level: diff < 0 ? "danger" : "warn",
        title: `Cash difference: ${formatMoney(Math.abs(diff), money)} ${diff < 0 ? "too little" : "too much"}`,
        body: `Shift of ${s.userName}, computer ${reg.letter}. ${worker.name} counted the money.`,
        link: `/shifts/${s.id}`,
        branchId: s.branchId,
        permission: "shifts.view",
        key: `shift|${s.id}`,
      });
    }
    await logActivity({
      user: worker,
      action: "shift.close",
      entity: "shift",
      entityId: s.id,
      branchId: s.branchId,
      summary: `Closed the shift on computer ${reg.letter}. ${
        diff ? `${formatMoney(Math.abs(diff), money)} ${diff < 0 ? "too little" : "too much"}` : "The cash is right"
      }`,
    });
  }
  return closed.shift;
}
