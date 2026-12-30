import { z } from "zod";
import { route, body } from "@/lib/api";
import { can } from "@/lib/auth";
import { dayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { debtsOf } from "@/modules/buying/debts";
import { SupplierChange } from "@/modules/buying/rules";
import { changeSupplier, switchSupplier } from "@/modules/buying/service";

export const GET = route({ perm: "buying.view", feature: "buying" }, async ({ user, params }) => {
  const supplier = await db.supplier.findUniqueOrThrow({ where: { id: params.id } });
  const owe = can(user, "buying.pay")
    ? ((
        await debtsOf(db, dayKey(new Date(), user.timeZone), {
          supplierId: supplier.id,
          branchId: user.allBranches ? null : user.branchId,
        })
      ).get(supplier.id) ?? { debt: 0, overdue: 0, bills: 0 })
    : null;
  return { supplier, owe };
});

export const PUT = route({ perm: "buying.manage", feature: "buying" }, async ({ req, user, params }) => ({
  supplier: await changeSupplier(user, params.id, await body(req, SupplierChange)),
}));

/** A supplier is turned off, never deleted: old bills need it. */
export const PATCH = route({ perm: "buying.manage", feature: "buying" }, async ({ req, user, params }) => {
  const { active } = await body(req, z.object({ active: z.boolean() }));
  return { supplier: await switchSupplier(user, params.id, active) };
});
