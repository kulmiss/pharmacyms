import type { Prisma } from "@prisma/client";
import { route, query } from "@/lib/api";
import { db } from "@/lib/db";
import { dayKey } from "@/lib/dates";
import { pageArgs } from "@/lib/paging";
import { listBranch } from "@/modules/stock/branch";
import { dayOf, toDate } from "@/modules/stock/rules";

/** Bills of suppliers. show = "open" (not paid), "late" (should be paid already), "" (all). First to pay is on top. */
export const GET = route({ perm: "buying.pay", feature: "buying" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const show = q.get("show") ?? "";
  const search = q.get("q")?.trim();
  const today = dayKey(new Date(), user.timeZone);
  const base: Prisma.DeliveryWhereInput = {
    kind: { in: ["BUY", "OLD"] },
    supplierId: q.get("supplierId") || { not: null },
    ...(branchId ? { branchId } : {}),
  };
  const open: Prisma.DeliveryWhereInput = { total: { gt: db.delivery.fields.paid } };
  const late: Prisma.DeliveryWhereInput = { ...open, dueDate: { lt: toDate(today)! } };
  const where: Prisma.DeliveryWhereInput = {
    ...base,
    ...(show === "open" ? open : show === "late" ? late : {}),
    ...(search
      ? {
          OR: [
            { billNo: { contains: search, mode: "insensitive" } },
            { supplier: { name: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const sum = async (w: Prisma.DeliveryWhereInput) => {
    const r = await db.delivery.aggregate({
      where: { ...base, ...w },
      _sum: { total: true, paid: true },
      _count: true,
    });
    return { bills: r._count, money: Number(r._sum.total ?? 0) - Number(r._sum.paid ?? 0) };
  };
  const [bills, total, openSum, lateSum] = await Promise.all([
    db.delivery.findMany({
      where,
      orderBy: show ? [{ dueDate: { sort: "asc", nulls: "last" } }, { number: "asc" }] : [{ number: "desc" }],
      skip,
      take,
      include: { supplier: { select: { id: true, name: true } } },
    }),
    db.delivery.count({ where }),
    sum(open),
    sum(late),
  ]);
  return {
    total,
    today,
    open: openSum,
    late: lateSum,
    bills: bills.map((b) => ({
      id: b.id,
      number: b.number,
      kind: b.kind,
      supplier: b.supplier!,
      branchId: b.branchId,
      billNo: b.billNo,
      at: b.at,
      dueDate: dayOf(b.dueDate),
      total: Number(b.total),
      paid: Number(b.paid),
      left: Math.round((Number(b.total) - Number(b.paid)) * 1000) / 1000,
      priced: b.priced,
    })),
  };
});
