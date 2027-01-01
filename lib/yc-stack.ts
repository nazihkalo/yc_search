import { unstable_cache } from "next/cache";

import { query } from "./db";
import { batchSortKey } from "./search";
import { logoDomain } from "./stack/logo-domains";
import { categoryInfo, categoryRank } from "./vendor-categories";

// Public pages on the tools YC startups use, read from the vendors each YC company
// names on its own trust, privacy and subprocessor pages (company_vendors). They
// answer "what stack do YC startups use" questions with numbers a reader can check.

/** A tool named by fewer YC companies than this is left off the pages. */
export const MIN_STACK_COMPANIES = 3;
const SAMPLES_PER_VENDOR = 6;

export type StackCompany = { id: number; name: string; batch: string | null };

export type StackVendor = {
  id: number;
  name: string;
  domain: string | null;
  category: string;
  count: number;
  recentCount: number;
  samples: StackCompany[];
};

export type StackCategory = {
  key: string;
  slug: string;
  label: string;
  group: string;
  /** YC companies that name at least one tool in this category. */
  companies: number;
  vendors: StackVendor[];
};

export type StackSummary = {
  /** YC companies with at least one listed tool: the denominator for every share. */
  companies: number;
  ycCompanies: number;
  recentCompanies: number;
  /** The batch years counted as recent, e.g. "2026–2027". */
  recentLabel: string | null;
  categories: StackCategory[];
  top: StackVendor[];
};

/** Sentences scraped off a page ("Continuous security and compliance monitoring") with no domain are not tools. */
export function looksLikeTool(name: string, domain: string | null) {
  return Boolean(domain) || name.trim().split(/\s+/).length <= 3;
}

type Row = {
  company_id: number;
  vendor_id: string;
  category: string;
  name: string;
  domain: string | null;
  company_name: string;
  batch: string | null;
  top_company: number;
  launched_at: string | null;
};

async function loadStack(): Promise<StackSummary> {
  const [rows, totals] = await Promise.all([
    // Spellings of one vendor ("Anthropic, PBC") count as the vendor they were merged into.
    query<Row>(`
      WITH e AS (
        SELECT DISTINCT cv.company_id, COALESCE(v.stack_merged_into, v.id) AS vid
        FROM company_vendors cv
        JOIN companies c ON c.id = cv.company_id AND c.source_kind = 'yc'
        JOIN vendors v ON v.id = cv.vendor_id
      )
      SELECT e.company_id, e.vid::text AS vendor_id, COALESCE(t.stack_category, 'other') AS category,
        COALESCE(NULLIF(t.stack_name, ''), t.canonical_name) AS name, NULLIF(t.domain, '') AS domain,
        c.name AS company_name, c.batch, COALESCE(c.top_company, 0) AS top_company, c.launched_at::text AS launched_at
      FROM e
      JOIN vendors t ON t.id = e.vid
      JOIN companies c ON c.id = e.company_id
    `),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM companies WHERE source_kind = 'yc'`),
  ]);

  const yearOf = (batch: string | null) => (batch ? batchSortKey(batch).year : null);
  const years = rows.map((row) => yearOf(row.batch)).filter((year): year is number => year !== null);
  const maxYear = years.length > 0 ? Math.max(...years) : null;
  const isRecent = (batch: string | null) => {
    const year = yearOf(batch);
    return maxYear !== null && year !== null && year >= maxYear - 1;
  };

  const allCompanies = new Set<number>();
  const recentCompanies = new Set<number>();
  const categoryCompanies = new Map<string, Set<number>>();
  const vendors = new Map<string, StackVendor & { pool: Array<StackCompany & { rank: number }> }>();

  for (const row of rows) {
    allCompanies.add(row.company_id);
    const recent = isRecent(row.batch);
    if (recent) recentCompanies.add(row.company_id);
    let vendor = vendors.get(row.vendor_id);
    if (!vendor) {
      vendor = {
        id: Number(row.vendor_id),
        name: row.name,
        domain: row.domain,
        category: row.category,
        count: 0,
        recentCount: 0,
        samples: [],
        pool: [],
      };
      vendors.set(row.vendor_id, vendor);
    }
    vendor.count += 1;
    if (recent) vendor.recentCount += 1;
    // Notable companies first, then the newest.
    vendor.pool.push({
      id: row.company_id,
      name: row.company_name,
      batch: row.batch,
      rank: Number(row.top_company) * 1e13 + Number(row.launched_at ?? 0),
    });
  }

  const kept: StackVendor[] = [];
  for (const vendor of vendors.values()) {
    if (vendor.count < MIN_STACK_COMPANIES || !looksLikeTool(vendor.name, vendor.domain)) continue;
    const samples = vendor.pool
      .sort((a, b) => b.rank - a.rank)
      .slice(0, SAMPLES_PER_VENDOR)
      .map(({ id, name, batch }) => ({ id, name, batch }));
    kept.push({
      id: vendor.id,
      name: vendor.name,
      domain: logoDomain(vendor.name, vendor.domain),
      category: vendor.category,
      count: vendor.count,
      recentCount: vendor.recentCount,
      samples,
    });
    for (const sample of vendor.pool) {
      const set = categoryCompanies.get(vendor.category) ?? new Set<number>();
      set.add(sample.id);
      categoryCompanies.set(vendor.category, set);
    }
  }
  kept.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const categories: StackCategory[] = [...new Set(kept.map((vendor) => vendor.category))]
    .map((key) => ({
      ...categoryInfo(key),
      companies: categoryCompanies.get(key)?.size ?? 0,
      vendors: kept.filter((vendor) => vendor.category === key),
    }))
    .sort((a, b) => {
      if (a.key === "other" || b.key === "other") return a.key === "other" ? 1 : -1;
      return b.companies - a.companies || categoryRank(a.key) - categoryRank(b.key);
    });

  return {
    companies: allCompanies.size,
    ycCompanies: totals[0]?.n ?? 0,
    recentCompanies: recentCompanies.size,
    recentLabel: maxYear !== null ? `${maxYear - 1}–${maxYear}` : null,
    categories,
    top: kept.slice(0, 25),
  };
}

export const getStack = unstable_cache(loadStack, ["yc-stack-v2"], { revalidate: 3600 });

export async function findStackCategory(slug: string) {
  const stack = await getStack();
  const category = stack.categories.find((entry) => entry.slug === slug);
  return category ? { stack, category } : null;
}

export function stackCategoryHref(category: { slug: string }) {
  return `/stack/${category.slug}`;
}

export function stackCategoryHrefForKey(key: string) {
  return `/stack/${categoryInfo(key).slug}`;
}

export function share(count: number, total: number) {
  if (total === 0) return "0%";
  const value = (100 * count) / total;
  return value >= 10 || value === 0 ? `${Math.round(value)}%` : `${value.toFixed(1)}%`;
}
