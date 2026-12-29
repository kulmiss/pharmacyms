import { cache } from "react";
import { db } from "@/lib/db";
import { getFeatures } from "@/lib/features";
import { getSettings } from "@/lib/settings";
import { siteTexts, type WebsiteSettings } from "@/lib/website";

// Everything the public pages need: settings, what is switched on, and the open branches.
export const publicData = cache(async () => load());
/** The same, but with a website that is not published yet. Only for the preview of the super admin. */
export const previewData = (website: WebsiteSettings) => load(website);

async function load(website?: WebsiteSettings) {
  const [settings, on, branches] = await Promise.all([
    getSettings().then((s) => (website ? { ...s, website } : s)),
    getFeatures(),
    db.branch.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, address: true, phone: true, hours: true, lat: true, lng: true },
    }),
  ]);
  return {
    settings,
    /** t("top.title") = the text; also the questions and the words of customers. */
    ...siteTexts(settings.website, { company: settings.branding.name }),
    name: settings.branding.name,
    /** false = the whole website is off. The preview still works. */
    on: on.public_site || !!website,
    list: on.public_branches,
    branches,
  };
}
export type PublicData = Awaited<ReturnType<typeof publicData>>;
export type PublicBranch = PublicData["branches"][number];
