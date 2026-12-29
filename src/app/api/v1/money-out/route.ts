import { body, query, route } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { addMoneyOut, MoneyOutInput, moneyOutWhere } from "@/modules/sales/money-out";

export const GET = route({ perm: "moneyout.view", feature: "money_out" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const where = moneyOutWhere(user, q);
  const [rows, total, sums] = await Promise.all([
    db.moneyOut.findMany({
      where,
      orderBy: [{ at: "desc" }, { id: "asc" }],
      skip,
      take,
      include: { shift: { select: { userName: true } } },
    }),
    db.moneyOut.count({ where }),
    db.moneyOut.groupBy({ by: ["kind"], where: { AND: [where, { removedAt: null }] }, _sum: { amount: true } }),
  ]);
  const sumOf = (kind: string) => Number(sums.find((s) => s.kind === kind)?._sum.amount ?? 0);
  return {
    total,
    costs: sumOf("COST"),
    bank: sumOf("BANK"),
    rows: rows.map(({ shift, ...m }) => ({ ...m, amount: Number(m.amount), box: shift?.userName ?? null })),
  };
});

export const POST = route({ perm: "moneyout.add", feature: "money_out", once: true }, async ({ req, user }) =>
  addMoneyOut(user, await body(req, MoneyOutInput)),
);
