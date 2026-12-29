import { query, route } from "@/lib/api";
import { can } from "@/lib/auth";
import { dayKey, moveDay } from "@/lib/dates";
import { firstSteps } from "@/modules/dashboard/first-steps";
import { waitingNow } from "@/modules/dashboard/waiting";
import { salesByDay, salesByPayment, salesByProduct, type Scope, type Sums } from "@/modules/reports/service";
import { listBranch } from "@/modules/stock/branch";

const DAYS = 14;
/** Home: the numbers of today, the last days, and what waits. A cashier sees only the own sales. */
export const GET = route({ feature: "dashboard" }, async ({ req, user }) => {
  const asked = query(req).get("branchId");
  const today = dayKey(new Date(), user.timeZone);
  const all = can(user, "sales.view");
  const cost = can(user, "costs.view") && all;
  const scope: Scope = {
    from: moveDay(today, 1 - DAYS),
    to: today,
    branchId: listBranch(user, asked),
    userId: all ? undefined : user.id,
    timeZone: user.timeZone,
  };
  const sees = all || can(user, "sales.sell");
  const [waits, start, days, pays, products] = await Promise.all([
    waitingNow(user, asked),
    firstSteps(user),
    sees ? salesByDay(scope) : null,
    sees ? salesByPayment({ ...scope, from: today }) : [],
    all ? salesByProduct({ ...scope, from: moveDay(today, -6) }) : [],
  ]);
  const show = (s: Sums) => ({
    sales: s.sales,
    net: s.net,
    discount: s.discount,
    returned: s.returned,
    profit: cost ? s.profit : null,
  });
  return {
    waits,
    start,
    mine: !all,
    sales: days && {
      today: show(days[DAYS - 1]),
      yesterday: show(days[DAYS - 2]),
      days: days.map((d) => ({ day: d.day, net: d.net })),
      pays: pays.map((p) => ({ name: p.name, net: p.net })),
      best: products.slice(0, 5).map((p) => ({ id: p.id, name: p.name, qty: p.qty, net: p.net })),
    },
  };
});
