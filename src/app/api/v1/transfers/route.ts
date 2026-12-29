import { route, body, query } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { listBranch } from "@/modules/stock/branch";
import { NewTransfer, sendTransfer } from "@/modules/stock/transfers";

export const GET = route({ perm: "stock.transfer", feature: "transfers" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const branchId = listBranch(user, q.get("branchId"));
  const status = q.get("status");
  const where = {
    ...(branchId ? { OR: [{ fromBranchId: branchId }, { toBranchId: branchId }] } : {}),
    ...(status ? { status } : {}),
  };
  const [transfers, total] = await Promise.all([
    db.transfer.findMany({
      where,
      orderBy: { number: "desc" },
      skip,
      take,
      include: { _count: { select: { lines: true } } },
    }),
    db.transfer.count({ where }),
  ]);
  return { total, transfers: transfers.map(({ _count, ...t }) => ({ ...t, lines: _count.lines })) };
});

export const POST = route({ perm: "stock.transfer", feature: "transfers", once: true }, async ({ req, user }) => ({
  transfer: await sendTransfer(user, await body(req, NewTransfer)),
}));
