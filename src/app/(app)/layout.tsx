import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { appData, markOf } from "@/lib/app-data";
import { can, getCurrentUser } from "@/lib/auth";
import { usesEarlyAnswers } from "@/lib/device";
import { getSettings } from "@/lib/settings";
import { staffMetadata } from "@/lib/staff-metadata";
import { typedEarlyScript } from "@/lib/typed-early";
import { AppShell } from "@/components/shell";

export const dynamic = "force-dynamic";
export const generateMetadata = staffMetadata;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [data, s] = await Promise.all([appData(user), getSettings()]);
  // A new pharmacy: first the setup page (country, money, first branch). Then everything else.
  if (!s.pharmacy.setupDone && can(user, "settings.manage")) redirect("/setup");
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: typedEarlyScript }} />
      <AppShell
        early={usesEarlyAnswers((await headers()).get("user-agent") ?? "")}
        value={{ ...data, mark: markOf(data) }}
      >
        {children}
      </AppShell>
    </>
  );
}
