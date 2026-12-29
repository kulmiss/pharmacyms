// The list of all reports. No database here, so the screen can use it too.

type Rights = { permissions: string[]; isSuperAdmin?: boolean };
export type ReportKind = {
  key: string;
  label: string;
  group: "Sales" | "Money" | "Stock" | "Safety";
  /** One line that says what the numbers mean. */
  note: string;
  /** How it is now. The dates do nothing. */
  noDates?: boolean;
  /** The worker needs this right too (all need "See reports"). */
  perm?: string;
  feature?: string;
  /** Draw this column as bars, one for each line. */
  bars?: string;
};

const NET = "Net sales = sold, minus what customers brought back.";

export const REPORTS = [
  { key: "sales_day", label: "Sales by day", group: "Sales", note: NET, bars: "net" },
  {
    key: "sales_week",
    label: "Sales by week",
    group: "Sales",
    note: `Each week starts on Monday. ${NET}`,
    bars: "net",
  },
  { key: "sales_month", label: "Sales by month", group: "Sales", note: NET, bars: "net" },
  { key: "sales_branch", label: "Sales by branch", group: "Sales", note: NET },
  { key: "sales_worker", label: "Sales by worker", group: "Sales", note: `The worker who sold. ${NET}` },
  { key: "sales_product", label: "Sales by product", group: "Sales", note: `The most money first. ${NET}` },
  { key: "best", label: "Best sellers", group: "Sales", note: "The 50 products that are in the most sales." },
  {
    key: "payments",
    label: "Payment types",
    group: "Money",
    note: "How customers paid, and how money went back to them.",
  },
  {
    key: "profit",
    label: "Profit",
    group: "Money",
    note: "Profit = net sales without tax, minus the buying price. Medicine that came back and was thrown away is a loss.",
    perm: "costs.view",
  },
  { key: "tax", label: "Tax", group: "Money", note: "The tax in the sales, minus the tax in the returns." },
  {
    key: "debts",
    label: "Supplier debts",
    group: "Money",
    note: "What we owe each supplier now.",
    noDates: true,
    perm: "buying.pay",
    feature: "buying",
  },
  {
    key: "money_out",
    label: "Money out",
    group: "Money",
    note: "Small costs, and cash that went to the bank. Lines that were taken back are not here.",
    perm: "moneyout.view",
    feature: "money_out",
  },
  {
    key: "cash",
    label: "Cash count",
    group: "Money",
    note: "Closed shifts. Below 0 = cash was missing.",
    perm: "shifts.view",
  },
  {
    key: "stock_value",
    label: "Stock value",
    group: "Stock",
    note: "What is in stock now, at buying prices. The selling price is counted with the smallest unit that is sold.",
    noDates: true,
    perm: "costs.view",
  },
  {
    key: "expiry",
    label: "Expiry dates",
    group: "Stock",
    note: "Expired products, and products that expire soon. The first to expire is on top.",
    noDates: true,
  },
  {
    key: "low_stock",
    label: "Low stock",
    group: "Stock",
    note: "Products that are at their lowest number, or below it.",
    noDates: true,
  },
  {
    key: "slow",
    label: "Slow products",
    group: "Stock",
    note: "In stock, but not sold in these dates, or there is enough for more than 180 days.",
  },
  { key: "returns", label: "Returns", group: "Safety", note: "What customers brought back.", feature: "returns" },
  { key: "discounts", label: "Discounts", group: "Safety", note: "The biggest discount first.", feature: "discounts" },
  { key: "cancelled", label: "Cancelled sales", group: "Safety", note: "With the reason and the name." },
] as const satisfies readonly ReportKind[];

export type ReportType = (typeof REPORTS)[number]["key"];
const ALL: readonly ReportKind[] = REPORTS;
export const reportKind = (key: string) => ALL.find((r) => r.key === key);

/** The reports that this person may open. */
export const reportsFor = (user: Rights, on: (feature: string) => boolean) =>
  ALL.filter((r) => (!r.perm || user.permissions.includes(r.perm)) && (!r.feature || on(r.feature)));
