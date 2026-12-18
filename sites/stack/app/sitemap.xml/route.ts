import { SITEMAP_PAGE, sitemapEntries, sitemapIndex } from "../../sitemap";

export const dynamic = "force-dynamic";

/** Index of the sitemap files; it grows a file per 10,000 pages as the graph grows. */
export async function GET() {
  const entries = await sitemapEntries();
  return sitemapIndex(Math.max(1, Math.ceil(entries.length / SITEMAP_PAGE)));
}
