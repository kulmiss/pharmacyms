import { route, query } from "@/lib/api";
import { db } from "@/lib/db";
import { branchScope, can } from "@/lib/auth";
import { searchDigits } from "@/lib/phone";
import { hideSuperAdmin } from "@/modules/workers/service";

// Quick search on every page. Answers while you type.
export const GET = route({}, async ({ req, user }) => {
  const q = (query(req).get("q") ?? "").trim();
  if (q.length < 2) return { workers: [] };
  const digits = searchDigits(q);
  const isPhone = digits.length >= 4 && /^\+?[\d\s-]+$/.test(q);
  const workers = can(user, "users.view")
    ? await db.user.findMany({
        where: {
          ...branchScope(user),
          ...hideSuperAdmin(user),
          ...(isPhone ? { phone: { contains: digits } } : { name: { contains: q, mode: "insensitive" } }),
        },
        take: 4,
        select: { id: true, name: true, phone: true },
      })
    : [];
  return { workers };
});
