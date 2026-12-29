import { body, route } from "@/lib/api";
import { CancelInput, cancelSale } from "@/modules/sales/returns";

/** The cashier can ask at the counter: then a manager with the right types the PIN. */
export const POST = route({ perm: ["sales.cancel", "sales.sell"], feature: "sales" }, async ({ req, user, params }) => {
  await cancelSale(user, params.id, await body(req, CancelInput));
  return { ok: true };
});
