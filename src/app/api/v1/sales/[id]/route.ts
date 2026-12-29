import { route } from "@/lib/api";
import { oneSale } from "@/modules/sales/lists";

export const GET = route({ perm: ["sales.view", "sales.sell"], feature: "sales" }, async ({ user, params }) => ({
  sale: await oneSale(user, params.id),
}));
