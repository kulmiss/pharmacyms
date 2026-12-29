// Base setup. Safe to run many times. Makes:
// - the 7 ready-made roles
// - the first super admin (from .env)
// The real system starts empty: no branches, products or sales. The setup page asks for the country and the money.
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/bcrypt";
import { READY_ROLES } from "../src/lib/permissions";
import { adminPasswordProblem } from "../src/lib/https";

const db = new PrismaClient();

export async function baseSeed() {
  for (const r of READY_ROLES) {
    await db.role.upsert({
      where: { key: r.key },
      create: { ...r, builtIn: true },
      // The owner can change what a role may do, so an update never puts it back. Only the super admin always has all.
      update:
        r.key === "super_admin"
          ? { permissions: r.permissions, isSuperAdmin: true, allBranches: true, maxDiscount: 100 }
          : {},
    });
  }
  const phone = process.env.SUPERADMIN_PHONE;
  const password = process.env.SUPERADMIN_PASSWORD;
  const anySuper = await db.user.findFirst({ where: { roles: { some: { isSuperAdmin: true } } } });
  if (anySuper) return;
  if (!phone || !password) {
    console.log("No super admin yet. Set SUPERADMIN_PHONE and SUPERADMIN_PASSWORD in .env and run again.");
  } else if (adminPasswordProblem()) {
    // Only when the first super admin is made. A system that already has one is never stopped here.
    console.error(`The super admin was NOT made: ${adminPasswordProblem()}`);
    process.exitCode = 1;
  } else {
    await db.user.create({
      data: {
        name: process.env.SUPERADMIN_NAME || "Super Admin",
        phone,
        passwordHash: await hash(password, { cost: 10 }),
        roles: { connect: { key: "super_admin" } },
      },
    });
    console.log("Super admin made.");
  }
}

if (require.main === module) {
  baseSeed()
    .then(() => console.log("Base setup done."))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
}
