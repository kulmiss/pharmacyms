"use client";
import { useAddress } from "@/lib/address";
import useSWR from "swr";
import { fetcher } from "@/lib/client";
import { useFresh } from "@/lib/use-fresh";
import { PageHeader, Skeleton, Tabs } from "@/components/ui";
import { useApp } from "@/components/app-context";
import { useLeaveGuard } from "@/components/leave-guard";
import type { ApiData } from "@/lib/api-types";
import type { GET as SettingsGet } from "@/app/api/v1/settings/route";
import { Branding } from "@/modules/settings/ui/branding";
import { CountryAndMoney, Payments, Receipt, Selling, Tax } from "@/modules/settings/ui/pharmacy";
import { Rules } from "@/modules/settings/ui/rules";
import { LoginSafety } from "@/modules/settings/ui/login";
import { TwilioKeys } from "@/modules/settings/ui/twilio";
import { TelegramBot } from "@/modules/settings/ui/telegram";
import { EmailAccount } from "@/modules/settings/ui/email";

type Tab =
  | "branding"
  | "country"
  | "selling"
  | "tax"
  | "payments"
  | "receipt"
  | "rules"
  | "login"
  | "twilio"
  | "telegram"
  | "email";

export default function SettingsPage() {
  const { user, can } = useApp();
  // A role can have only the tax right. Then the page shows only that tab.
  const all = can("settings.manage");
  const { data, mutate } = useSWR<ApiData<typeof SettingsGet>>(useFresh("/settings"), fetcher);
  const tabs: { key: Tab; label: string }[] = [
    ...(all
      ? ([
          { key: "branding", label: "Name and look" },
          { key: "country", label: "Country and money" },
          { key: "selling", label: "Selling" },
        ] as const)
      : []),
    ...(can("tax.manage") ? ([{ key: "tax", label: "Tax" }] as const) : []),
    ...(all
      ? ([
          { key: "payments", label: "Payments" },
          { key: "receipt", label: "Receipt" },
          { key: "rules", label: "Rules" },
          { key: "login", label: "Login safety" },
        ] as const)
      : []),
    ...(user.isSuperAdmin
      ? ([
          { key: "twilio", label: "SMS" },
          { key: "telegram", label: "Telegram" },
          { key: "email", label: "Email" },
        ] as const)
      : []),
  ];
  const [tab, setTab] = useAddress<Tab>(
    "tab",
    all ? "branding" : "tax",
    tabs.map((t) => t.key),
  );
  const guard = useLeaveGuard("Your changes are not saved.");
  const onSaved = () => {
    guard.saved();
    void mutate();
  };
  return (
    <div>
      {guard.dialog}
      <PageHeader
        title="Settings"
        sub={all ? "The look, the money and the rules of your pharmacy." : "The tax of your pharmacy."}
      />
      <Tabs tabs={tabs} value={tab} onChange={(t) => guard.check(() => setTab(t))} />
      {!data ? (
        <Skeleton />
      ) : (
        <div {...guard.watch}>
          {tab === "branding" && <Branding s={data.settings} onSaved={onSaved} />}
          {tab === "country" && <CountryAndMoney s={data.settings} onSaved={onSaved} />}
          {tab === "selling" && <Selling s={data.settings} onSaved={onSaved} />}
          {tab === "tax" && <Tax s={data.settings} onSaved={onSaved} />}
          {tab === "payments" && <Payments s={data.settings} onSaved={onSaved} />}
          {tab === "receipt" && <Receipt s={data.settings} onSaved={onSaved} />}
          {tab === "rules" && <Rules s={data.settings} info={data} onSaved={onSaved} />}
          {tab === "login" && <LoginSafety s={data.settings} onSaved={onSaved} />}
          {tab === "twilio" && user.isSuperAdmin && <TwilioKeys onSaved={guard.saved} />}
          {tab === "telegram" && user.isSuperAdmin && <TelegramBot onSaved={onSaved} />}
          {tab === "email" && user.isSuperAdmin && <EmailAccount onSaved={onSaved} />}
        </div>
      )}
    </div>
  );
}
