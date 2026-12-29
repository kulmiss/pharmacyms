import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { can, getCurrentUser } from "@/lib/auth";
import { usesEarlyAnswers } from "@/lib/device";
import { getFeatures } from "@/lib/features";
import { getSettings, moneyOf } from "@/lib/settings";
import { staffMetadata } from "@/lib/staff-metadata";
import { typedEarlyScript } from "@/lib/typed-early";
import { AppShell } from "@/components/shell";

export const dynamic = "force-dynamic";
export const generateMetadata = staffMetadata;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [features, s] = await Promise.all([getFeatures(), getSettings()]);
  // A new pharmacy: first the setup page (country, money, first branch). Then everything else.
  if (!s.pharmacy.setupDone && can(user, "settings.manage")) redirect("/setup");
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: typedEarlyScript }} />
      <AppShell
        early={usesEarlyAnswers((await headers()).get("user-agent") ?? "")}
        value={{
          user,
          features,
          branding: s.branding,
          calendar: s.calendar,
          idleLogoutMinutes: s.idleLogoutMinutes,
          demo: process.env.DEMO_MODE === "true",
          money: moneyOf(s),
          tax: s.tax,
          receipt: s.receipt,
          payPlaces: {
            mobile: s.payments.mobile.filter((p) => p.on),
            bank: s.payments.bank.filter((p) => p.on),
          },
          counter: {
            scanner: s.scanner,
            blockExpired: s.blockExpired,
            expiryDays: s.expiryDays,
            returnDays: s.returnDays,
            offlineDays: s.offlineDays,
          },
        }}
      >
        {children}
      </AppShell>
    </>
  );
}
