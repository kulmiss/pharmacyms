// The list of all features (modules). Each one can be turned ON or OFF
// on the Feature Switches page. "core" features are always ON.
// "needs" = other features this one cannot work without.

export type FeatureDef = {
  key: string;
  name: string;
  description: string;
  core?: boolean;
  needs?: string[];
  defaultOn?: boolean; // default true
};

export const FEATURES: FeatureDef[] = [
  { key: "login", name: "Login", description: "Log in with phone and password.", core: true },
  { key: "sales", name: "Selling", description: "Sell at the counter, take payments and print receipts.", core: true },
  { key: "stock", name: "Products and stock", description: "Products, batches and expiry dates.", core: true },
  { key: "places", name: "Branches", description: "The branches of the pharmacy.", core: true },
  { key: "workers", name: "Workers and roles", description: "Workers, roles and permissions.", core: true },
  { key: "settings", name: "Settings", description: "Settings and the look.", core: true },
  { key: "activity", name: "Activity Log", description: "Saves who did what and when.", core: true },

  {
    key: "offline",
    name: "Selling without internet",
    description: "Sales are saved on the computer when the internet stops, and sent later.",
    needs: ["sales"],
  },
  { key: "hold", name: "Hold a sale", description: "Put a sale on hold and open it again.", needs: ["sales"] },
  {
    key: "discounts",
    name: "Discounts",
    description: "Workers give discounts up to the limit of their role.",
    needs: ["sales"],
  },
  { key: "returns", name: "Returns", description: "Take medicine back from customers.", needs: ["sales"] },
  {
    key: "money_out",
    name: "Money out",
    description: "Write down small costs that are paid from the cash box.",
    needs: ["sales"],
  },
  {
    key: "buying",
    name: "Buying and suppliers",
    description: "Suppliers, orders, bills and debts.",
    needs: ["stock"],
  },
  {
    key: "transfers",
    name: "Sending between branches",
    description: "Send products from one branch to another.",
    needs: ["stock", "places"],
  },
  { key: "shortcuts", name: "Keyboard shortcuts", description: "Fast keys for work at the counter." },
  { key: "messages", name: "SMS", description: "Send SMS (Twilio). Used for password codes." },
  {
    key: "reset_sms",
    name: "Password reset by SMS",
    description: "Workers get a code by SMS to set a new password.",
    needs: ["messages"],
  },
  { key: "public_site", name: "Website", description: "The public website of the pharmacy." },
  {
    key: "public_branches",
    name: "Branches on the website",
    description: "A public page with all branches, opening hours and phones.",
    needs: ["places", "public_site"],
  },
  { key: "dashboard", name: "Home charts", description: "Numbers and charts on the home page.", needs: ["sales"] },
  { key: "reports", name: "Reports", description: "Sales, stock and money reports. Excel and PDF.", needs: ["sales"] },
  { key: "watchdog", name: "Watchdog", description: "Strange activity and system health.", needs: ["activity"] },
];

export const FEATURE_MAP = Object.fromEntries(FEATURES.map((f) => [f.key, f]));

/** All features that `key` needs, directly or not. */
export function neededBy(key: string, seen = new Set<string>()): string[] {
  for (const n of FEATURE_MAP[key]?.needs ?? []) {
    if (!seen.has(n)) {
      seen.add(n);
      neededBy(n, seen);
    }
  }
  return [...seen];
}

/** All features that need `key`, directly or not. */
export function dependentsOf(key: string): string[] {
  return FEATURES.filter((f) => neededBy(f.key).includes(key)).map((f) => f.key);
}
