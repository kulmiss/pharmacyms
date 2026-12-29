import { redirect } from "next/navigation";
import { ToastProvider } from "@/components/ui";
import { can, getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { staffMetadata } from "@/lib/staff-metadata";

export const dynamic = "force-dynamic";
export const generateMetadata = staffMetadata;

// The setup of a new pharmacy. No menu here: there is nothing else to do yet.
export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "settings.manage") || (await getSettings()).pharmacy.setupDone) redirect("/");
  return (
    <div id="staff-look" className="min-h-screen">
      <ToastProvider>{children}</ToastProvider>
    </div>
  );
}
