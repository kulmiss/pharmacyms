import {
  Bell,
  BookOpen,
  Building2,
  DatabaseBackup,
  Home,
  KeyRound,
  PanelsTopLeft,
  Pill,
  Radio,
  ScrollText,
  Settings,
  ShieldAlert,
  Tags,
  ToggleRight,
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
    items: [{ href: "/", label: "Home", icon: Home }],
  },
  {
    label: "Products",
    items: [
      { href: "/products", label: "Products", icon: Pill, perm: "products.view" },
      { href: "/products/prices", label: "Price changes", icon: Tags, perm: "products.view" },
    ],
  },
  {
    label: "Reports and alerts",
    items: [
      { href: "/watchdog", label: "Watchdog", icon: ShieldAlert, perm: "watchdog.view", feature: "watchdog" },
      { href: "/activity", label: "Activity Log", icon: ScrollText, perm: "activity.view", feature: "activity" },
      { href: "/alerts", label: "Alerts", icon: Bell },
    ],
  },
  {
    label: "Setup",
    items: [
      { href: "/branches", label: "Branches", icon: Building2, perm: "branches.manage" },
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
