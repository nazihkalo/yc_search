import { query } from "./db";
import { FACET_PATH, listFacets } from "./directory";
import { SITE_URL } from "./site";
import { getStack, stackCategoryHref } from "./yc-stack";

// Read from the live database on each request, so a newly synced company is listed with no deploy.

/** Well under the protocol's 50,000 URLs per file, so a file stays fast to serve. */
export const SITEMAP_PAGE = 10_000;

export async function sitemapPaths(): Promise<string[]> {
  const [facets, stack, companies, founders, vendors] = await Promise.all([
    listFacets(),
    getStack(),
    query<{ id: number }>(`SELECT id FROM companies ORDER BY id`),
    query<{ id: string }>(`SELECT id FROM founders ORDER BY id`),
    query<{ id: string }>(
      `SELECT v.id FROM vendors v WHERE EXISTS (SELECT 1 FROM company_vendors cv WHERE cv.vendor_id = v.id) ORDER BY v.id`,
    ),
  ]);
  return [
    "/",
    "/explore",
    ...Object.values(FACET_PATH),
    ...facets.map((facet) => `${FACET_PATH[facet.kind]}/${facet.slug}`),
    ...(stack.companies > 0 ? ["/stack", ...stack.categories.map(stackCategoryHref)] : []),
    ...companies.map((row) => `/companies/${row.id}`),
    ...founders.map((row) => `/founders/${row.id}`),
    ...vendors.map((row) => `/vendors/${row.id}`),
  ];
}

const xml = (body: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });

export function sitemapIndex(parts: number) {
  const items = Array.from({ length: parts }, (_, part) => `<sitemap><loc>${SITE_URL}/sitemaps/${part}.xml</loc></sitemap>`).join("");
  return xml(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</sitemapindex>`);
}

export function sitemapPart(paths: string[]) {
  const items = paths.map((path) => `<url><loc>${SITE_URL}${path}</loc></url>`).join("");
  return xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</urlset>`);
}
