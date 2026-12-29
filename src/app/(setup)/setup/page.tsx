import { getSettings } from "@/lib/settings";
import { SetupForm } from "@/modules/settings/ui/setup-form";

export const metadata = { title: "Set up your pharmacy" };

export default async function SetupPage() {
  const s = await getSettings();
  return <SetupForm s={{ branding: s.branding, pharmacy: s.pharmacy, tax: s.tax, calendar: s.calendar }} />;
}
