import { route, body, fail } from "@/lib/api";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { sameText } from "@/lib/same-text";
import { BranchFields } from "@/modules/branches/rules";

// Every logged-in worker can see the names of the branches (needed to pick one).
export const GET = route({}, async () => {
  const branches = await db.branch.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { users: { where: { active: true } } } } },
  });
  return { branches };
});

const Schema = BranchFields.partial().extend({ name: BranchFields.shape.name });

export const POST = route({ perm: "branches.manage", once: true }, async ({ req, user }) => {
  const data = await body(req, Schema);
  // The lock makes two clicks at the same moment wait for each other, so the check below sees the first one.
  const b = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('branch-name'))`;
    if (await tx.branch.findFirst({ where: { name: sameText(data.name) }, select: { id: true } }))
      fail(400, "A branch with this name already exists.", "name");
    return tx.branch.create({ data });
  });
  await logActivity({
    user,
    action: "branch.create",
    entity: "branch",
    entityId: b.id,
    summary: `Added branch ${b.name}`,
    after: b,
    branchId: b.id,
  });
  return { branch: b };
});
