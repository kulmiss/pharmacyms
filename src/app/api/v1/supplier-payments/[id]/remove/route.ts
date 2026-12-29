import { z } from "zod";
import { route, body } from "@/lib/api";
import { removePayment } from "@/modules/buying/service";

const Why = z.object({ reason: z.string().trim().min(3, "Please write why.").max(300, "300 letters max.") });

/** Takes back a payment that was typed wrong. It stays in the list with the name and the reason. */
export const POST = route({ perm: "buying.pay", feature: "buying" }, async ({ req, user, params }) => {
  await removePayment(user, params.id, (await body(req, Why)).reason);
});
