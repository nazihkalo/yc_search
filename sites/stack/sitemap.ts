import { getCatalog, getPricingCounts, getSitemapRows } from "./cached";
import { STACK_CATEGORIES } from "../../lib/stack/providers";
import { topicsForCategories } from "../../lib/stack/topics";
import { SITE_URL } from "./brand";
import { companyHref, inOrder, companyTopicHref, pricingHref, vendorHref, versusHref } from "./links";

// The sitemap is read from the live graph on each request: a company that gains
// a tool gains its topic pages here, with no build or deploy.

/** Well under the protocol's 50,000 URLs per file, so a file stays fast to serve. */
export const SITEMAP_PAGE = 10_000;

/** Comparisons worth finding in a search engine: the leaders of each category, where each has enough companies to say something. */
export const VERSUS_LEADERS = 4;
export const VERSUS_MIN_COMPANIES = 10;

/** Fewer published prices than this is no comparison. */
export const PRICING_MIN_TOOLS = 3;

type Entry = { path: string; updated?: Date };

export async function sitemapEntries(): Promise<Entry[]> {
  const { companies, vendors, categories } = await getSitemapRows();
  const catalog = await getCatalog(), pricing = await getPricingCounts();
  const known = new Set<string>(STACK_CATEGORIES.map((category) => category.id));
  return [
    { path: "/" }, { path: "/method" }, { path: "/find" }, { path: "/versus" }, { path: "/pricing" }, { path: "/my-stack" }, { path: "/switches" }, { path: "/agents" },
    ...STACK_CATEGORIES.flatMap((category) => {
      const leaders = catalog.filter((tool) => tool.category === category.id && tool.companies >= VERSUS_MIN_COMPANIES).slice(0, VERSUS_LEADERS);
      return leaders.flatMap((a, index) => leaders.slice(index + 1).map((b) => ({ path: versusHref(inOrder([a, b])) })));
    }),
    ...pricing.filter((row) => row.published >= PRICING_MIN_TOOLS).map((row) => ({ path: pricingHref(row.category) })),
    ...categories.filter((category) => known.has(category.id)).map((category) => ({ path: `/category/${category.id}`, updated: category.updated })),
    // An uncategorised vendor is a name read from a document and not yet reviewed ("Guide", "12"): its page is noindex.
    ...vendors.filter((vendor) => vendor.category && known.has(vendor.category)).map((vendor) => ({ path: vendorHref(vendor), updated: vendor.updated })),
    ...companies.flatMap((company) => [
      { path: companyHref(company), updated: company.updated },
      ...topicsForCategories(company.categories).map((topic) => ({ path: companyTopicHref(company, topic), updated: company.updated })),
    ]),
  ];
}

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (char) => `&#${char.charCodeAt(0)};`);
const xml = (body: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, {
  headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
});

export function sitemapIndex(parts: number) {
  const items = Array.from({ length: parts }, (_, part) => `<sitemap><loc>${SITE_URL}/sitemaps/${part}.xml</loc></sitemap>`).join("");
  return xml(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</sitemapindex>`);
}

export function sitemapPart(entries: Entry[]) {
  const items = entries.map((entry) => `<url><loc>${escapeXml(SITE_URL + entry.path)}</loc>${entry.updated ? `<lastmod>${entry.updated.toISOString()}</lastmod>` : ""}</url>`).join("");
  return xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</urlset>`);
}
