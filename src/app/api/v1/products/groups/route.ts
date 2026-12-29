import { route } from "@/lib/api";
import { db } from "@/lib/db";

/** The groups and makers that are used already: ideas for the form, and the filter of the list. */
export const GET = route({ perm: "products.view" }, async () => {
  const [groups, makers] = await Promise.all([
    db.product.findMany({ distinct: ["groupName"], select: { groupName: true }, orderBy: { groupName: "asc" } }),
    db.product.findMany({
      distinct: ["maker"],
      select: { maker: true },
      orderBy: { maker: "asc" },
      take: 1000,
    }),
  ]);
  return {
    groups: groups.map((g) => g.groupName).filter(Boolean),
    makers: makers.map((m) => m.maker).filter(Boolean),
  };
});
