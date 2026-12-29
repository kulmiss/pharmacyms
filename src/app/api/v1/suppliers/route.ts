import { route, body } from "@/lib/api";
import { can } from "@/lib/auth";
import { dayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { debtsOf } from "@/modules/buying/debts";
import { SupplierInput } from "@/modules/buying/rules";
import { saveSupplier } from "@/modules/buying/service";

/** All suppliers. The debt only for people who may see debts, and only of the branches that they see. */
export const GET = route({ perm: ["buying.view", "stock.receive"], feature: "buying" }, async ({ user }) => {
  const seeDebt = can(user, "buying.pay");
  const [suppliers, debts] = await Promise.all([
    db.supplier.findMany({ orderBy: { name: "asc" } }),
    seeDebt
      ? debtsOf(db, dayKey(new Date(), user.timeZone), { branchId: user.allBranches ? null : user.branchId })
      : null,
  ]);
  const none = { debt: 0, overdue: 0, bills: 0 };
  return { suppliers: suppliers.map((s) => ({ ...s, owe: debts ? (debts.get(s.id) ?? none) : null })) };
});

export const POST = route({ perm: "buying.manage", feature: "buying", once: true }, async ({ req, user }) => ({
  supplier: await saveSupplier(user, await body(req, SupplierInput)),
}));
