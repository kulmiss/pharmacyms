import { route, body } from "@/lib/api";
import { decideCount, Decision } from "@/modules/stock/counts";

export const POST = route({ perm: ["stock.approve", "stock.count"] }, async ({ req, user, params }) => {
  await decideCount(user, params.id, await body(req, Decision));
});
