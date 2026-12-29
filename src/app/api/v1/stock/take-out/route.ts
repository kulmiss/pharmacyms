import { route, body } from "@/lib/api";
import { takeOut, TakeOutInput } from "@/modules/stock/take-out";

export const POST = route({ perm: "stock.remove", once: true }, async ({ req, user }) => {
  await takeOut(user, await body(req, TakeOutInput));
});
