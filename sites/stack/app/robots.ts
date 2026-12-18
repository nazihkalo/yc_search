import type { MetadataRoute } from "next";

import { SITE_URL } from "../brand";

export default function robots(): MetadataRoute.Robots {
  // /compare takes any combination of companies, so it is left to links, not crawling.
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/compare"] }, sitemap: `${SITE_URL}/sitemap.xml`, host: SITE_URL };
}
