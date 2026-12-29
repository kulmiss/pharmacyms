import { z } from "zod";
import { route, body } from "@/lib/api";
import { stopOrder } from "@/modules/buying/service";

const Why = z.object({ reason: z.string().trim().min(3, "Please write why.").max(300, "300 letters max.") });

export const POST = route({ perm: "buying.manage", feature: "buying" }, async ({ req, user, params }) => {
  await stopOrder(user, params.id, (await body(req, Why)).reason);
});
