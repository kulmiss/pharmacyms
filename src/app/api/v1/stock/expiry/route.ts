import { route, query } from "@/lib/api";
import { can } from "@/lib/auth";
import { dayKey } from "@/lib/dates";
import { pageArgs } from "@/lib/paging";
import { getSettings } from "@/lib/settings";
import { listBranch } from "@/modules/stock/branch";
import { expiryCounts, expiryList } from "@/modules/stock/lists";
import { toBatch } from "@/modules/stock/move";

/** show = "expired", or a number of days from Settings (30, 60, 90). */
export const GET = route({ perm: "stock.view" }, async ({ req, user }) => {
  const q = query(req);
  const { take, skip } = pageArgs(q, {});
  const { expiryDays } = await getSettings();
  const days = [...expiryDays].sort((a, b) => a - b);
  const branchId = listBranch(user, q.get("branchId"));
  const today = dayKey(new Date(), user.timeZone);
  const show = q.get("show") ?? "expired";
  const [counts, { batches, total }] = await Promise.all([
    expiryCounts(branchId, today, days),
    expiryList({
      branchId,
      today,
      days: show === "expired" ? null : (days.find((d) => d === Number(show)) ?? days[0]),
      q: q.get("q")?.trim(),
      skip,
      take,
    }),
  ]);
  const seeCost = can(user, "costs.view");
  return {
    today,
    counts,
    total,
    batches: batches.map((b) => ({
      ...toBatch(b, seeCost),
      product: {
        id: b.product.id,
        name: b.product.name,
        strength: b.product.strength,
        generic: b.product.generic,
        shelf: b.product.shelf,
        units: b.product.units.map((u) => ({ name: u.name, size: u.size })),
      },
    })),
  };
});
