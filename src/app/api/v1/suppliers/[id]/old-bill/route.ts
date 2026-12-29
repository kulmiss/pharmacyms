import { route, body } from "@/lib/api";
import { OldBillInput } from "@/modules/buying/rules";
import { addOldBill } from "@/modules/buying/service";

/** A bill from before this system. */
export const POST = route({ perm: "buying.pay", feature: "buying", once: true }, async ({ req, user, params }) => {
  const b = await addOldBill(user, params.id, await body(req, OldBillInput));
  return { bill: { id: b.id, number: b.number } };
});
