import { z } from "zod";
import { body, route } from "@/lib/api";
import { removeMoneyOut } from "@/modules/sales/money-out";

const Schema = z.object({ why: z.string().trim().min(3, "Please write why.").max(300) });
/** A wrong line is taken back. It stays in the list with the name and the reason. */
export const DELETE = route({ perm: "moneyout.add", feature: "money_out" }, async ({ req, user, params }) => {
  await removeMoneyOut(user, params.id, (await body(req, Schema)).why);
  return { ok: true };
});
