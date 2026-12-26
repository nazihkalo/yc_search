import type { MetadataRoute } from "next";

import { SITE_URL } from "../brand";

export default function robots(): MetadataRoute.Robots {
  // These take any combination of companies, tools or filters, so they are left to links, not crawling.
  return { rules: { userAgent: "*", allow: ["/", "/api/v1/openapi.json"], disallow: ["/api/", "/compare", "/find?", "/find/export", "/mcp", "/my-stack?", "/shortlist?"] }, sitemap: `${SITE_URL}/sitemap.xml`, host: SITE_URL };
}
