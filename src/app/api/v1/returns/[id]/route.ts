import { z } from "zod";
import { body, route } from "@/lib/api";
import { decide } from "@/modules/sales/returns";

const Schema = z.object({ state: z.enum(["BACK", "GONE"]) });
/** What happens with one product that came back. id = the line of the return. */
export const POST = route({ perm: "returns.do", feature: "returns" }, async ({ req, user, params }) => {
  await decide(user, params.id, (await body(req, Schema)).state);
  return { ok: true };
});
