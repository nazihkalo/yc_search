import { SITEMAP_PAGE, sitemapIndex, sitemapPaths } from "../../lib/sitemap";

export const dynamic = "force-dynamic";

/** Index of the sitemap files: one file per 10,000 pages. */
export async function GET() {
  const paths = await sitemapPaths();
  return sitemapIndex(Math.max(1, Math.ceil(paths.length / SITEMAP_PAGE)));
}
