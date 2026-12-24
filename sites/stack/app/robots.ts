import type { MetadataRoute } from "next";

import { SITE_URL } from "../brand";

export default function robots(): MetadataRoute.Robots {
  // These take any combination of companies, tools or filters, so they are left to links, not crawling.
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/compare", "/find?", "/find/export", "/my-stack?", "/shortlist?"] }, sitemap: `${SITE_URL}/sitemap.xml`, host: SITE_URL };
}
