import { route, body, query } from "@/lib/api";
import { db } from "@/lib/db";
import { pageArgs } from "@/lib/paging";
import { PaymentInput } from "@/modules/buying/rules";
import { paySupplier } from "@/modules/buying/service";

export const GET = route({ perm: "buying.pay", feature: "buying" }, async ({ req, user, params }) => {
  const { take, skip } = pageArgs(query(req), {});
  const where = { supplierId: params.id, ...(user.allBranches ? {} : { branchId: user.branchId ?? "__none__" }) };
  const [payments, total] = await Promise.all([
    db.supplierPayment.findMany({
      where,
      orderBy: [{ at: "desc" }, { id: "desc" }],
      skip,
      take,
      include: { delivery: { select: { id: true, number: true, billNo: true } } },
    }),
    db.supplierPayment.count({ where }),
  ]);
  return { total, payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })) };
});

export const POST = route({ perm: "buying.pay", feature: "buying", once: true }, async ({ req, user, params }) => {
  const p = await paySupplier(user, params.id, await body(req, PaymentInput));
  return { payment: { id: p.id } };
});
