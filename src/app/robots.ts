import type { MetadataRoute } from "next";
import { getFeatures } from "@/lib/features";

export const dynamic = "force-dynamic";

/** For Google and others: only the website of the pharmacy may be found. Nothing of the demo, and nothing when it is off. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const open = process.env.DEMO_MODE !== "true" && (await getFeatures()).public_site;
  return {
    rules: open
      ? {
          userAgent: "*",
          allow: ["/$", "/about", "/our-branches", "/api/v1/files/branding/", "/_next/"],
          disallow: "/",
        }
      : { userAgent: "*", disallow: "/" },
  };
}
