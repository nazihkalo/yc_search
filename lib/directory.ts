import { unstable_cache } from "next/cache";

import { query } from "./db";
import { batchSortKey } from "./search";

// Public list pages of YC companies by batch, industry and tag. They answer
// "who is building X" questions with one citable page each.

export type FacetKind = "batch" | "industry" | "tag";

export type Facet = { kind: FacetKind; name: string; label: string; slug: string; count: number };

export type DirectoryCompany = {
  id: number;
  name: string;
  one_liner: string | null;
  batch: string | null;
  industry: string | null;
  status: string | null;
  team_size: number | null;
  is_hiring: number;
  top_company: number;
  all_locations: string | null;
  small_logo_thumb_url: string | null;
};

export const FACET_PATH: Record<FacetKind, string> = { batch: "/batches", industry: "/industries", tag: "/tags" };

/** Tags with fewer companies than this get no page: too thin to be useful. */
const MIN_TAG_COMPANIES = 5;
/** The most companies one page lists. The heading still states the full count. */
export const DIRECTORY_PAGE_LIMIT = 200;

const TAGS_SQL = `CASE WHEN c.tags ~ '^\\s*\\[' THEN c.tags::jsonb ELSE '[]'::jsonb END`;

export function facetSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/\s*->\s*/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function facetHref(kind: FacetKind, name: string) {
  return `${FACET_PATH[kind]}/${facetSlug(name)}`;
}

/** "B2B -> Infrastructure" reads as "Infrastructure (B2B)". */
function industryLabel(name: string) {
  const parts = name.split(/\s*->\s*/);
  return parts.length > 1 ? `${parts[parts.length - 1]} (${parts.slice(0, -1).join(", ")})` : name;
}

async function loadFacets(): Promise<Facet[]> {
  const [batches, industries, tags] = await Promise.all([
    query<{ name: string; count: number }>(
      `SELECT c.batch AS name, COUNT(*)::int AS count FROM companies c
       WHERE c.source_kind = 'yc' AND c.batch IS NOT NULL AND c.batch <> '' GROUP BY c.batch`,
    ),
    // A top-level industry also counts the companies filed under its sub-industries.
    query<{ name: string; count: number }>(
      `WITH names AS (
         SELECT DISTINCT industry AS name FROM companies WHERE source_kind = 'yc' AND industry IS NOT NULL AND industry <> ''
         UNION SELECT DISTINCT subindustry FROM companies WHERE source_kind = 'yc' AND subindustry IS NOT NULL AND subindustry <> ''
       )
       SELECT n.name, COUNT(c.id)::int AS count FROM names n
       JOIN companies c ON c.source_kind = 'yc'
         AND (c.industry = n.name OR c.subindustry = n.name OR c.subindustry LIKE n.name || ' -> %')
       WHERE n.name <> 'Unspecified'
       GROUP BY n.name`,
    ),
    query<{ name: string; count: number }>(
      `SELECT t AS name, COUNT(*)::int AS count FROM companies c, jsonb_array_elements_text(${TAGS_SQL}) t
       WHERE c.source_kind = 'yc' GROUP BY t HAVING COUNT(*) >= ${MIN_TAG_COMPANIES}`,
    ),
  ]);

  const facets: Facet[] = [];
  const seen = new Set<string>();
  const add = (kind: FacetKind, name: string, label: string, count: number) => {
    const slug = facetSlug(name);
    // Two names that slug the same keep the larger one, so a URL never means two lists.
    if (!slug || seen.has(`${kind}:${slug}`)) return;
    seen.add(`${kind}:${slug}`);
    facets.push({ kind, name, label, slug, count });
  };

  batches
    .sort((a, b) => {
      const left = batchSortKey(a.name);
      const right = batchSortKey(b.name);
      return (right.year ?? 0) - (left.year ?? 0) || right.seasonOrder - left.seasonOrder;
    })
    .forEach((row) => add("batch", row.name, row.name, row.count));
  industries.sort((a, b) => b.count - a.count).forEach((row) => add("industry", row.name, industryLabel(row.name), row.count));
  tags.sort((a, b) => b.count - a.count).forEach((row) => add("tag", row.name, row.name, row.count));
  return facets;
}

export const listFacets = unstable_cache(loadFacets, ["directory-facets-v1"], { revalidate: 3600 });

export async function facetsOf(kind: FacetKind) {
  return (await listFacets()).filter((facet) => facet.kind === kind);
}

export async function findFacet(kind: FacetKind, slug: string) {
  return (await facetsOf(kind)).find((facet) => facet.slug === slug) ?? null;
}

const MEMBERSHIP: Record<FacetKind, string> = {
  batch: `c.batch = @name::text`,
  industry: `(c.industry = @name::text OR c.subindustry = @name::text OR c.subindustry LIKE @name::text || ' -> %')`,
  tag: `${TAGS_SQL} ? @name::text`,
};

/** Companies in a facet, the notable and active ones first. */
export async function facetCompanies(facet: Facet): Promise<DirectoryCompany[]> {
  return query<DirectoryCompany>(
    `SELECT c.id, c.name, c.one_liner, c.batch, c.industry, c.status, c.team_size, c.is_hiring, c.top_company,
            c.all_locations, c.small_logo_thumb_url
     FROM companies c
     WHERE c.source_kind = 'yc' AND ${MEMBERSHIP[facet.kind]}
     ORDER BY c.top_company DESC, (c.status = 'Active') DESC, c.is_hiring DESC, c.team_size DESC NULLS LAST, c.name
     LIMIT ${DIRECTORY_PAGE_LIMIT}`,
    { name: facet.name },
  );
}

export type FacetStats = {
  total: number;
  active: number;
  hiring: number;
  industries: Array<{ name: string; count: number }>;
  batches: Array<{ name: string; count: number }>;
};

/** Counts over the whole facet, not just the listed rows, stated as plain sentences an answer can quote. */
export async function facetStats(facet: Facet): Promise<FacetStats> {
  const where = `c.source_kind = 'yc' AND ${MEMBERSHIP[facet.kind]}`;
  const [totals, industries, batches] = await Promise.all([
    query<{ total: number; active: number; hiring: number }>(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE c.status = 'Active')::int AS active,
              COUNT(*) FILTER (WHERE c.is_hiring = 1)::int AS hiring
       FROM companies c WHERE ${where}`,
      { name: facet.name },
    ),
    query<{ name: string; count: number }>(
      `SELECT c.industry AS name, COUNT(*)::int AS count FROM companies c
       WHERE ${where} AND c.industry IS NOT NULL AND c.industry <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT 4`,
      { name: facet.name },
    ),
    query<{ name: string; count: number }>(
      `SELECT c.batch AS name, COUNT(*)::int AS count FROM companies c
       WHERE ${where} AND c.batch IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 4`,
      { name: facet.name },
    ),
  ]);
  return { ...(totals[0] ?? { total: 0, active: 0, hiring: 0 }), industries, batches };
}
