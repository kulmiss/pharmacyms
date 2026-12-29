// All permissions in the system. Each one is a thing a person may do.
// Roles are lists of these keys. One worker can have more than one role: then the worker may do what any of them may do.

export type PermGroup = { group: string; perms: { key: string; label: string }[] };

export const PERMISSION_GROUPS: PermGroup[] = [
  {
    group: "Selling",
    perms: [
      { key: "sales.sell", label: "Sell at the counter" },
      { key: "sales.view", label: "See the sales of all workers" },
      { key: "sales.cancel", label: "Cancel a sale (with a reason)" },
      { key: "returns.do", label: "Take medicine back from a customer" },
      { key: "approvals.give", label: "Say yes to big discounts and returns" },
    ],
  },
  {
    group: "Money",
    perms: [
      { key: "shifts.do", label: "Open and close a cashier shift" },
      { key: "shifts.view", label: "See the shifts and money differences of all workers" },
      { key: "moneyout.add", label: "Write down small costs (money out)" },
      { key: "moneyout.view", label: "See small costs (money out)" },
      { key: "costs.view", label: "See buying prices and profit" },
    ],
  },
  {
    group: "Products",
    perms: [
      { key: "products.view", label: "See products" },
      { key: "products.manage", label: "Add and change products" },
      { key: "prices.manage", label: "Change selling prices" },
    ],
  },
  {
    group: "Stock",
    perms: [
      { key: "stock.view", label: "See stock and expiry dates" },
      { key: "stock.receive", label: "Put new deliveries in stock" },
      { key: "stock.remove", label: "Take out broken, lost or expired products" },
      { key: "stock.count", label: "Count the stock" },
      { key: "stock.approve", label: "Say yes to a stock count" },
      { key: "stock.transfer", label: "Send products to another branch, and receive them" },
    ],
  },
  {
    group: "Buying and suppliers",
    perms: [
      { key: "buying.view", label: "See suppliers and orders" },
      { key: "buying.manage", label: "Make orders and change suppliers" },
      { key: "buying.pay", label: "Pay suppliers and see debts" },
    ],
  },
  {
    group: "Reports and alerts",
    perms: [
      { key: "reports.view", label: "See reports" },
      { key: "reports.export", label: "Download reports (Excel, PDF)" },
      { key: "watchdog.view", label: "See the Watchdog page" },
      { key: "activity.view", label: "See the Activity Log" },
    ],
  },
  {
    group: "Pharmacy setup",
    perms: [
      { key: "branches.manage", label: "Add and change branches" },
      { key: "users.view", label: "See workers" },
      { key: "users.manage", label: "Add and change workers" },
      { key: "users.unlock", label: "Unlock locked accounts" },
      { key: "users.logoutAll", label: "Log a worker out of all devices" },
      { key: "users.online", label: "See who is logged in now" },
      { key: "roles.manage", label: "Make roles and change permissions" },
      { key: "settings.manage", label: "Change settings and the look" },
      { key: "tax.manage", label: "Change the tax settings" },
      { key: "features.manage", label: "Turn parts of the system on and off" },
    ],
  },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => p.key));

const CASHIER = ["sales.sell", "shifts.do", "products.view", "stock.view"];
const PHARMACIST = [...CASHIER, "sales.view", "returns.do", "stock.remove", "stock.count"];
const STOCK = [
  "products.view",
  "products.manage",
  "stock.view",
  "stock.receive",
  "stock.remove",
  "stock.count",
  "stock.transfer",
  "buying.view",
];
const MANAGER = [
  ...new Set([
    ...PHARMACIST,
    ...STOCK,
    "sales.cancel",
    "approvals.give",
    "shifts.view",
    "moneyout.add",
    "moneyout.view",
    "costs.view",
    "stock.approve",
    "buying.manage",
    "reports.view",
    "users.view",
    "users.unlock",
    "activity.view",
  ]),
];
const ACCOUNTANT = [
  "sales.view",
  "shifts.view",
  "moneyout.view",
  "moneyout.add",
  "costs.view",
  "products.view",
  "stock.view",
  "buying.view",
  "buying.pay",
  "reports.view",
  "reports.export",
];
const OWNER = ALL_PERMISSIONS.filter((p) => p !== "features.manage");

export type ReadyRole = {
  key: string;
  name: string;
  description: string;
  permissions: string[];
  isSuperAdmin: boolean;
  allBranches: boolean;
  /** The biggest discount (percent of a sale) this role gives without a manager. */
  maxDiscount: number;
};

export const READY_ROLES: ReadyRole[] = [
  {
    key: "super_admin",
    name: "Super admin",
    description: "Builds and runs the system. Can do everything.",
    permissions: ALL_PERMISSIONS,
    isSuperAdmin: true,
    allBranches: true,
    maxDiscount: 100,
  },
  {
    key: "owner",
    name: "Owner",
    description: "Sees all branches. Sets prices, workers and settings.",
    permissions: OWNER,
    isSuperAdmin: false,
    allBranches: true,
    maxDiscount: 100,
  },
  {
    key: "manager",
    name: "Manager",
    description: "Runs one branch. Says yes to big discounts, returns and stock counts.",
    permissions: MANAGER,
    isSuperAdmin: false,
    allBranches: false,
    maxDiscount: 20,
  },
  {
    key: "pharmacist",
    name: "Pharmacist",
    description: "Sells medicine, looks after expiry dates and takes back medicine.",
    permissions: PHARMACIST,
    isSuperAdmin: false,
    allBranches: false,
    maxDiscount: 5,
  },
  {
    key: "cashier",
    name: "Cashier",
    description: "Sells at the counter and counts the money of the shift.",
    permissions: CASHIER,
    isSuperAdmin: false,
    allBranches: false,
    maxDiscount: 0,
  },
  {
    key: "stock_worker",
    name: "Stock worker",
    description: "Receives deliveries, counts stock and sends products to branches.",
    permissions: STOCK,
    isSuperAdmin: false,
    allBranches: false,
    maxDiscount: 0,
  },
  {
    key: "accountant",
    name: "Accountant",
    description: "Sees the money of all branches, supplier debts and reports.",
    permissions: ACCOUNTANT,
    isSuperAdmin: false,
    allBranches: true,
    maxDiscount: 0,
  },
];

// Some permissions cannot be used without another one (the page or list is hidden without it).
// When a role gets the first, it also gets the second.
export const NEEDS: Record<string, string[]> = {
  "sales.sell": ["products.view", "stock.view", "shifts.do"],
  "sales.cancel": ["sales.view"],
  "returns.do": ["sales.view"],
  "approvals.give": ["sales.view"],
  "moneyout.add": ["moneyout.view"],
  "products.manage": ["products.view"],
  "prices.manage": ["products.view"],
  "stock.view": ["products.view"],
  "stock.receive": ["stock.view"],
  "stock.remove": ["stock.view"],
  "stock.count": ["stock.view"],
  "stock.approve": ["stock.count"],
  "stock.transfer": ["stock.view"],
  "buying.view": ["products.view"],
  "buying.manage": ["buying.view", "costs.view"],
  "buying.pay": ["buying.view", "costs.view"],
  "reports.export": ["reports.view"],
  "users.manage": ["users.view"],
  "users.unlock": ["users.view"],
  "users.logoutAll": ["users.view"],
  "users.online": ["users.view"],
};

/** The permissions, plus everything they need (also what the needed ones need). */
export function withNeeds(perms: string[]): string[] {
  const out = new Set(perms);
  const todo = [...perms];
  while (todo.length) {
    for (const n of NEEDS[todo.pop()!] ?? [])
      if (!out.has(n)) {
        out.add(n);
        todo.push(n);
      }
  }
  return [...out];
}

/** Permissions that are not in "mine". */
export const missingFrom = (perms: string[], mine: string[]) => perms.filter((p) => !mine.includes(p));

// Rights that change things for every branch. Only a role that sees all branches can have them.
export const COMPANY_PERMS = [
  "branches.manage",
  "settings.manage",
  "tax.manage",
  "roles.manage",
  "features.manage",
  "prices.manage",
];

type RoleRights = { permissions: string[]; allBranches: boolean; isSuperAdmin: boolean };

/** The rights a role really has. A one-branch role never gets company-wide rights (also old roles saved before this rule). */
export function usablePermissions(role: RoleRights) {
  if (role.isSuperAdmin || role.allBranches) return role.permissions;
  return role.permissions.filter((p) => !COMPANY_PERMS.includes(p));
}

/** What a worker with these roles may do: everything that any of the roles may do. No role = nothing. */
export function mergeRoles(roles: (RoleRights & { name?: string; key?: string | null; maxDiscount?: number })[]) {
  return {
    isSuperAdmin: roles.some((r) => r.isSuperAdmin),
    allBranches: roles.some((r) => r.allBranches || r.isSuperAdmin),
    permissions: [...new Set(roles.flatMap(usablePermissions))],
    maxDiscount: Math.max(0, ...roles.map((r) => r.maxDiscount ?? 0)),
    name: roles.map((r) => r.name ?? "").join(", ") || "No role",
    keys: roles.flatMap((r) => (r.key ? [r.key] : [])),
  };
}

/** Strong accounts need the second login code (authenticator app): the super admin, and every role that sees all branches. */
export function needsTwoStepRole(role: { allBranches: boolean; isSuperAdmin: boolean }) {
  return role.isSuperAdmin || role.allBranches;
}

/** Can this person give (or change a role with) these rights? Only rights they have themselves. */
export function canGiveAll(actor: { isSuperAdmin: boolean; permissions: string[] }, perms: string[]) {
  return actor.isSuperAdmin || perms.every((p) => actor.permissions.includes(p));
}

/** Company-wide rights in a role that does not see all branches (not allowed). */
export const companyPermsInBranchRole = (perms: string[], allBranches: boolean) =>
  allBranches ? [] : perms.filter((p) => COMPANY_PERMS.includes(p));

/** The easy name of a permission, like "Add and change branches". */
export const permLabel = (key: string) =>
  PERMISSION_GROUPS.flatMap((g) => g.perms).find((p) => p.key === key)?.label ?? key;

/** Not a real right: no role can have it. The super admin may do everything, so only that person passes this check. */
export const ONLY_SUPER_ADMIN = "only-super-admin";
