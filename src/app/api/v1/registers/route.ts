import { route } from "@/lib/api";
import { db } from "@/lib/db";
import { branchScope } from "@/lib/auth";

export const GET = route({ perm: "settings.manage", feature: "sales" }, async ({ user }) => {
  const rows = await db.register.findMany({ where: branchScope(user), orderBy: { createdAt: "asc" } });
  const open = await db.shift.findMany({
    where: { closedAt: null, registerId: { in: rows.map((r) => r.id) } },
    select: { id: true, registerId: true, userName: true, openedAt: true },
  });
  return {
    computers: rows.map(({ secretHash: _, ...r }) => ({
      ...r,
      shift: open.find((s) => s.registerId === r.id) ?? null,
    })),
  };
});
