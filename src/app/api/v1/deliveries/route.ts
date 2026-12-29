import { route, body, query, dayParam } from "@/lib/api";
import { can } from "@/lib/auth";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { listBranch } from "@/modules/stock/branch";
import { DeliveryInput, saveDelivery } from "@/modules/stock/deliveries";
import { dayOf } from "@/modules/stock/rules";

export const GET = route({ perm: ["stock.receive", "buying.view"] }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const [from, to] = [dayParam(q.get("from"), false, user.timeZone), dayParam(q.get("to"), true, user.timeZone)];
  const search = q.get("q")?.trim();
  const where = {
    ...(branchId ? { branchId } : {}),
    ...(q.get("supplierId") ? { supplierId: q.get("supplierId") } : {}),
    ...(from || to ? { at: { gte: from, lte: to } } : {}),
    ...(search
      ? {
          OR: [
            { billNo: { contains: search, mode: "insensitive" as const } },
            { supplier: { name: { contains: search, mode: "insensitive" as const } } },
            ...(/^\d{1,9}$/.test(search) ? [{ number: Number(search) }] : []),
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.delivery.findMany({
      where,
      orderBy: { number: "desc" },
      skip,
      take,
      include: { supplier: { select: { id: true, name: true } }, _count: { select: { lines: true } } },
    }),
    db.delivery.count({ where }),
  ]);
  const seeCost = can(user, "costs.view");
  return {
    total,
    deliveries: rows.map(({ _count, ...d }) => ({
      ...d,
      dueDate: dayOf(d.dueDate),
      total: seeCost ? Number(d.total) : null,
      paid: seeCost ? Number(d.paid) : null,
      lines: _count.lines,
    })),
  };
});

export const POST = route({ perm: "stock.receive", once: true }, async ({ req, user }) => {
  const d = await saveDelivery(user, await body(req, DeliveryInput));
  return { delivery: { id: d.id, number: d.number } };
});
