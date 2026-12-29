// Lists of sales and shifts. A worker without "See the sales of all workers" sees only the own ones.
import type { Prisma } from "@prisma/client";
import { dayParam, fail } from "@/lib/api";
import { can, canSeeBranch, type CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listBranch } from "@/modules/stock/branch";
import { dayOf } from "@/modules/stock/rules";
import type { Paid } from "@/lib/sale";
import { approversOf } from "./approvals";
import { noCancel } from "./rules";
import { expectedCash } from "./shifts";

export function saleWhere(user: CurrentUser, q: URLSearchParams): Prisma.SaleWhereInput {
  const branchId = listBranch(user, q.get("branchId"));
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  const search = q.get("q")?.trim();
  const has = { contains: search, mode: "insensitive" as const };
  const only = q.get("only");
  return {
    ...(branchId ? { branchId } : {}),
    ...(can(user, "sales.view") ? {} : { userId: user.id }),
    ...(from || to ? { at: { gte: from, lte: to } } : {}),
    ...(q.get("shiftId") ? { shiftId: q.get("shiftId")! } : {}),
    ...(only === "problem" ? { problem: { not: "" }, problemSeen: null } : {}),
    ...(only === "cancelled" ? { status: "CANCELLED" } : {}),
    ...(only === "discount" ? { discount: { gt: 0 } } : {}),
    ...(only === "returned" ? { returns: { some: {} } } : {}),
    ...(only === "expired" ? { lines: { some: { expired: true } } } : {}),
    ...(["CASH", "MOBILE", "BANK"].includes(only ?? "") ? { payments: { some: { kind: only! } } } : {}),
    ...(search
      ? {
          OR: [
            { number: has },
            { userName: has },
            { lines: { some: { name: has } } },
            { payments: { some: { number: has } } },
          ],
        }
      : {}),
  };
}

/** One sale with everything. The buying price only for people who may see it. */
export async function oneSale(user: CurrentUser, id: string) {
  const s = await db.sale.findUniqueOrThrow({
    where: { id },
    include: {
      lines: { orderBy: { pos: "asc" }, include: { batches: true } },
      payments: true,
      shift: { select: { id: true, userName: true, closedAt: true } },
      returns: { orderBy: { at: "asc" }, include: { lines: { include: { line: { select: { name: true } } } } } },
    },
  });
  if (!canSeeBranch(user, s.branchId)) fail(404, "This sale does not exist.");
  if (!can(user, "sales.view") && s.userId !== user.id) fail(403, "You can only see your own sales.");
  const seeCost = can(user, "costs.view");
  const askCancel = s.status === "DONE" && !s.shift.closedAt && !can(user, "sales.cancel") && can(user, "sales.sell");
  const [cancellers, units, branch, register] = await Promise.all([
    askCancel ? approversOf(s.branchId, "sales.cancel") : [],
    db.productUnit.findMany({ where: { productId: { in: s.lines.map((l) => l.productId) } } }),
    db.branch.findUniqueOrThrow({ where: { id: s.branchId }, select: { name: true, address: true, phone: true } }),
    db.register.findUnique({ where: { id: s.registerId }, select: { letter: true, name: true } }),
  ]);
  const { bodyHash: _, cost, lines, payments, returns, ...sale } = s;
  return {
    ...sale,
    subtotal: Number(s.subtotal),
    discount: Number(s.discount),
    tax: Number(s.tax),
    total: Number(s.total),
    cost: seeCost ? Number(cost) : null,
    branch,
    register,
    /** Why it cannot be cancelled now. */
    noCancel: noCancel({ status: s.status, returns: returns.length, shiftClosed: !!s.shift.closedAt }),
    /** Who can say yes with a PIN, for a worker who may not cancel alone. */
    cancellers: cancellers.map(({ id, name }) => ({ id, name })),
    returns: returns.map((r) => ({
      id: r.id,
      number: r.number,
      at: r.at,
      userName: r.userName,
      approvedName: r.approvedName,
      reason: r.reason,
      total: Number(r.total),
      tax: Number(r.tax),
      /** The buying price of what is on sale again. */
      costBack: seeCost ? r.lines.filter((l) => l.state === "BACK").reduce((n, l) => n + Number(l.cost), 0) : 0,
      payments: r.payments as Paid[],
      lines: r.lines.map((l) => ({
        id: l.id,
        lineId: l.lineId,
        name: l.line.name,
        baseQty: l.baseQty,
        amount: Number(l.amount),
        state: l.state,
        units: units.filter((u) => u.productId === l.productId).map((u) => ({ name: u.name, size: u.size })),
      })),
    })),
    lines: lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      name: l.name,
      unitName: l.unitName,
      unitSize: l.unitSize,
      qty: l.qty,
      baseQty: l.baseQty,
      price: Number(l.price),
      gross: Number(l.gross),
      discount: Number(l.discount),
      tax: Number(l.tax),
      total: Number(l.total),
      cost: seeCost ? Number(l.cost) : null,
      expired: l.expired,
      batches: l.batches.map((b) => ({ id: b.id, batchNo: b.batchNo, expiry: dayOf(b.expiry), qty: b.qty })),
    })),
    payments: payments.map((p) => ({ ...p, amount: Number(p.amount), given: Number(p.given) })),
  };
}

export function shiftWhere(user: CurrentUser, q: URLSearchParams): Prisma.ShiftWhereInput {
  const branchId = listBranch(user, q.get("branchId"));
  const search = q.get("q")?.trim();
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  return {
    ...(branchId ? { branchId } : {}),
    ...(can(user, "shifts.view") ? {} : { userId: user.id }),
    ...(from || to ? { openedAt: { gte: from, lte: to } } : {}),
    ...(q.get("only") === "open" ? { closedAt: null } : {}),
    ...(q.get("only") === "difference" ? { difference: { not: 0 } } : {}),
    ...(search ? { userName: { contains: search, mode: "insensitive" } } : {}),
  };
}

export async function shiftFor(user: CurrentUser, id: string) {
  const s = await db.shift.findUniqueOrThrow({ where: { id } });
  if (!canSeeBranch(user, s.branchId)) fail(404, "This shift does not exist.");
  if (!can(user, "shifts.view") && s.userId !== user.id) fail(403, "You can only see your own shifts.");
  return s;
}

export async function oneShift(user: CurrentUser, id: string) {
  const s = await shiftFor(user, id);
  const [cash, pays, sums, register] = await Promise.all([
    expectedCash(db, s.id),
    db.salePayment.groupBy({
      by: ["kind", "name"],
      where: { sale: { shiftId: s.id, status: "DONE" } },
      _sum: { amount: true },
      _count: true,
      orderBy: [{ kind: "asc" }, { name: "asc" }],
    }),
    db.sale.aggregate({
      where: { shiftId: s.id, status: "DONE" },
      _sum: { total: true, discount: true },
      _count: true,
    }),
    db.register.findUnique({ where: { id: s.registerId }, select: { letter: true, name: true } }),
  ]);
  // The cashier must count without knowing the right number. So it is shown only after the shift is closed.
  const see = !!s.closedAt || can(user, "shifts.view");
  return {
    ...toShift(s),
    register,
    sales: sums._count,
    total: Number(sums._sum.total ?? 0),
    discount: Number(sums._sum.discount ?? 0),
    pays: see ? pays.map((p) => ({ kind: p.kind, name: p.name, n: p._count, amount: Number(p._sum.amount) })) : [],
    cash: see ? cash : null,
  };
}
const num = (v: Prisma.Decimal | null) => (v === null ? null : Number(v));
export const toShift = (s: Prisma.ShiftGetPayload<object>) => ({
  ...s,
  openCash: Number(s.openCash),
  countedCash: num(s.countedCash),
  expectedCash: num(s.expectedCash),
  difference: num(s.difference),
});
