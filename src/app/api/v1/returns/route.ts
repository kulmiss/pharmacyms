import type { Prisma } from "@prisma/client";
import { dayParam, query, route } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import type { Paid } from "@/lib/sale";
import { hasText } from "@/lib/same-text";
import { listBranch } from "@/modules/stock/branch";

/** Products that customers brought back: one line for each product. */
export const GET = route({ perm: ["returns.do", "sales.view"], feature: "returns" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const search = q.get("q")?.trim();
  const has = hasText(search);
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  const where: Prisma.SaleReturnLineWhereInput = {
    ret: { ...(branchId ? { branchId } : {}), ...(from || to ? { at: { gte: from, lte: to } } : {}) },
    ...(["WAITING", "BACK", "GONE"].includes(q.get("state") ?? "") ? { state: q.get("state")! } : {}),
    ...(search
      ? { OR: [{ line: { name: has } }, { ret: { userName: has } }, { ret: { sale: { number: has } } }] }
      : {}),
  };
  const [rows, total, sum] = await Promise.all([
    db.saleReturnLine.findMany({
      where,
      orderBy: [{ ret: { at: "desc" } }, { id: "asc" }],
      skip,
      take,
      include: { line: { select: { name: true } }, ret: { include: { sale: { select: { number: true } } } } },
    }),
    db.saleReturnLine.count({ where }),
    db.saleReturnLine.aggregate({ where, _sum: { amount: true } }),
  ]);
  const units = await db.productUnit.findMany({ where: { productId: { in: rows.map((r) => r.productId) } } });
  return {
    total,
    sum: Number(sum._sum.amount ?? 0),
    mayDecide: can(user, "returns.do"),
    lines: rows.map((r) => ({
      id: r.id,
      number: r.ret.number,
      saleId: r.ret.saleId,
      sale: r.ret.sale.number,
      at: r.ret.at,
      branchId: r.ret.branchId,
      userName: r.ret.userName,
      approvedName: r.ret.approvedName,
      reason: r.ret.reason,
      paid: (r.ret.payments as Paid[]).map((p) => p.name).join(", "),
      name: r.line.name,
      baseQty: r.baseQty,
      units: units.filter((u) => u.productId === r.productId).map((u) => ({ name: u.name, size: u.size })),
      amount: Number(r.amount),
      state: r.state,
      decidedName: r.decidedName,
    })),
  };
});
