import { route } from "@/lib/api";
import { counterStart } from "@/modules/sales/catalog";
import { registerOf } from "@/modules/sales/registers";

export const GET = route({ perm: ["sales.sell", "shifts.do"], feature: "sales" }, async ({ req, user }) => {
  const reg = await registerOf(req);
  return { start: reg && (await counterStart(reg, user)) };
});
