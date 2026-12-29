import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  ChartColumn,
  ClipboardList,
  ClipboardPen,
  Factory,
  Receipt,
  ReceiptText,
  ScanLine,
  Wallet,
  DatabaseBackup,
  HandCoins,
  History,
  Home,
  KeyRound,
  Monitor,
  PackagePlus,
  PanelsTopLeft,
  Pill,
  Radio,
  ScrollText,
  Settings,
  ShieldAlert,
  ShoppingBasket,
  Tags,
  ToggleRight,
  Truck,
  Undo2,
  UserCog,
} from "lucide-react";
import { ONLY_SUPER_ADMIN } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: typeof Home;
  perm?: string | string[];
  feature?: string;
};
export type NavGroup = { label: string; items: NavItem[] };

/** The big button on top of the menu (see shell.tsx). */
export const MAIN_BUTTON = "/sell";

// The side menu.
export const NAV: NavGroup[] = [
  {
    label: "Every day",
    items: [
      { href: "/", label: "Home", icon: Home },
      { href: "/sell", label: "Sell", icon: ScanLine, perm: ["sales.sell", "shifts.do"], feature: "sales" },
      { href: "/sales", label: "Sales", icon: Receipt, perm: ["sales.view", "sales.sell"], feature: "sales" },
      { href: "/returns", label: "Returns", icon: Undo2, perm: ["returns.do", "sales.view"], feature: "returns" },
      { href: "/money-out", label: "Money out", icon: HandCoins, perm: "moneyout.view", feature: "money_out" },
      { href: "/shifts", label: "Shifts", icon: Wallet, perm: ["shifts.view", "shifts.do"], feature: "sales" },
    ],
  },
  {
    label: "Products",
    items: [
      { href: "/products", label: "Products", icon: Pill, perm: "products.view" },
      { href: "/products/prices", label: "Price changes", icon: Tags, perm: "products.view" },
    ],
  },
  {
    label: "Stock",
    items: [
      { href: "/stock", label: "Stock", icon: Boxes, perm: "stock.view" },
      { href: "/stock/expiry", label: "Expiry dates", icon: CalendarClock, perm: "stock.view" },
      { href: "/stock/receive", label: "Receive products", icon: PackagePlus, perm: "stock.receive" },
      { href: "/stock/deliveries", label: "Deliveries", icon: Truck, perm: ["stock.receive", "buying.view"] },
      { href: "/stock/counts", label: "Stock count", icon: ClipboardList, perm: "stock.count" },
      {
        href: "/stock/transfers",
        label: "Between branches",
        icon: ArrowLeftRight,
        perm: "stock.transfer",
        feature: "transfers",
      },
      { href: "/stock/moves", label: "Stock history", icon: History, perm: "stock.view" },
    ],
  },
  {
    label: "Buying",
    items: [
      { href: "/stock/buy", label: "What to buy", icon: ShoppingBasket, perm: ["buying.view", "stock.receive"] },
      { href: "/buying/orders", label: "Orders", icon: ClipboardPen, perm: "buying.view", feature: "buying" },
      { href: "/buying/suppliers", label: "Suppliers", icon: Factory, perm: "buying.view", feature: "buying" },
      { href: "/buying/bills", label: "Bills to pay", icon: ReceiptText, perm: "buying.pay", feature: "buying" },
    ],
  },
  {
    label: "Reports and alerts",
    items: [
      { href: "/reports", label: "Reports", icon: ChartColumn, perm: "reports.view", feature: "reports" },
      { href: "/watchdog", label: "Watchdog", icon: ShieldAlert, perm: "watchdog.view", feature: "watchdog" },
      { href: "/activity", label: "Activity Log", icon: ScrollText, perm: "activity.view", feature: "activity" },
      { href: "/alerts", label: "Alerts", icon: Bell },
    ],
  },
  {
    label: "Setup",
    items: [
      { href: "/branches", label: "Branches", icon: Building2, perm: "branches.manage" },
      { href: "/computers", label: "Computers", icon: Monitor, perm: "settings.manage", feature: "sales" },
      { href: "/workers", label: "Workers", icon: UserCog, perm: "users.view" },
      { href: "/workers/online", label: "Online now", icon: Radio, perm: "users.online" },
      { href: "/roles", label: "Roles", icon: KeyRound, perm: "roles.manage" },
      { href: "/settings", label: "Settings", icon: Settings, perm: ["settings.manage", "tax.manage"] },
      { href: "/website", label: "Website", icon: PanelsTopLeft, perm: ONLY_SUPER_ADMIN },
      { href: "/system", label: "Update and backup", icon: DatabaseBackup, perm: ONLY_SUPER_ADMIN },
      { href: "/features", label: "Feature Switches", icon: ToggleRight, perm: "features.manage" },
    ],
  },
  {
    label: "Help",
    items: [
      // Everyone can open Help. It shows only the help for the worker's own role.
      { href: "/help", label: "Help", icon: BookOpen },
    ],
  },
];
