import { redirect } from "next/navigation";
import { publicData } from "./data";
import { SiteFrame } from "./site-frame";

export const dynamic = "force-dynamic";

// Public pages (no login): Home, Branches and About us. The name and logo come from Settings, the colors and texts
// from the "Website" screen. These pages are always light, whatever the phone or app theme is.
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const data = await publicData();
  if (!data.on) redirect("/login"); // the website is turned off in Feature Switches
  return <SiteFrame data={data}>{children}</SiteFrame>;
}
