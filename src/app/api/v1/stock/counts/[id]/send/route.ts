import { route } from "@/lib/api";
import { sendCount } from "@/modules/stock/counts";

export const POST = route({ perm: "stock.count" }, async ({ user, params }) => {
  await sendCount(user, params.id);
});
