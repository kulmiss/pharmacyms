import { route } from "@/lib/api";
import { getFeatures } from "@/lib/features";
import { reportsFor } from "@/modules/reports/kinds";

/** The reports that this person may open. */
export const GET = route({ perm: "reports.view", feature: "reports" }, async ({ user }) => {
  const on = await getFeatures();
  return { reports: reportsFor(user, (f) => on[f]).map(({ key, label, group }) => ({ key, label, group })) };
});
