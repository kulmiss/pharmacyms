import { body, route } from "@/lib/api";
import { ReturnInput, returnInfo, takeBack } from "@/modules/sales/returns";

export const GET = route({ perm: "returns.do", feature: "returns" }, async ({ user, params }) =>
  returnInfo(user, params.id),
);
export const POST = route({ perm: "returns.do", feature: "returns", once: true }, async ({ req, user, params }) => ({
  ret: await takeBack(user, params.id, await body(req, ReturnInput)),
}));
