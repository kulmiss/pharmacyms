import { body, route } from "@/lib/api";
import { approveDiscount } from "@/modules/sales/approvals";
import { needRegister } from "@/modules/sales/registers";
import { ApproveInput } from "@/modules/sales/rules";

export const POST = route({ perm: "sales.sell", feature: "discounts" }, async ({ req, user }) => ({
  approval: await approveDiscount(await needRegister(req), user, await body(req, ApproveInput)),
}));
