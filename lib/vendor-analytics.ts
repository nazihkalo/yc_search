import { query } from "./db";
import type { SearchFilters, SearchParams } from "./search";

type VendorAnalyticsRow = {
  vendor_id: string | number;
  canonical_name: string;
  domain: string | null;
  vendor_category: string;
  company_id: number;
  relationship_type: string;
  relationship_category: string;
  source_kind: string;
};

export type VendorAnalyticsOptions = {
  topN?: number;
  category?: string | null;
  vendorQuery?: string | null;
  relationshipTypes?: string[];
  sourceListName?: string | null;
};

export type VendorAnalyticsPayload = {
  totalCompanies: number;
  totalRelationships: number;
  topVendors: Array<{
    id: number;
    name: string;
    category: string;
    domain: string | null;
    companyCount: number;
    relationshipCount: number;
    sourceCounts: Record<string, number>;
  }>;
  categories: Array<{ category: string; companyCount: number; relationshipCount: number }>;
  sourceKinds: Array<{ sourceKind: string; companyCount: number; relationshipCount: number }>;
  relationshipTypes: Array<{ relationshipType: string; companyCount: number; relationshipCount: number }>;
};

export type VendorDetailPayload = {
  vendor: {
    id: number;
    name: string;
    domain: string | null;
    category: string;
    companyCount: number;
    relationshipCount: number;
    sourceCounts: Record<string, number>;
    relationshipTypeCounts: Record<string, number>;
  };
  /** The most notable companies first, at most `limit` of them; `vendor.companyCount` is the full count. */
  companies: Array<{
    id: number;
    name: string;
    logoUrl: string | null;
    oneLiner: string | null;
    industry: string | null;
    batch: string | null;
    sourceKind: string;
    sourceRank: number | null;
    relationshipTypes: string[];
    /** One piece of evidence per company: the most confident one with a link. */
    evidence: {
      relationshipType: string;
      sourceType: string;
      confidence: number;
      url: string | null;
      snippet: string | null;
    };
  }>;
};

function buildCompanyFilterWhereClause(
  searchQuery: string,
  filters: SearchFilters,
  params: Record<string, string | number>,
  fragments: string[],
) {
  if (searchQuery.length > 0) {
    params.query = `%${searchQuery.toLowerCase()}%`;
    fragments.push(`
      (
        LOWER(c.name) LIKE @query
        OR LOWER(c.one_liner) LIKE @query
        OR LOWER(c.long_description) LIKE @query
        OR LOWER(c.search_text) LIKE @query
      )
    `);
  }

  if (filters.sources.length > 0) {
    const placeholders = filters.sources.map((_, index) => `@source_${index}`);
    filters.sources.forEach((source, index) => {
      params[`source_${index}`] = source;
    });
    fragments.push(`c.source_kind IN (${placeholders.join(", ")})`);
  }

  if (filters.isHiring) fragments.push("c.is_hiring = 1");
  if (filters.nonprofit) fragments.push("c.nonprofit = 1");
  if (filters.topCompany) fragments.push("c.top_company = 1");

  if (filters.batches.length > 0) {
    const placeholders = filters.batches.map((_, index) => `@batch_${index}`);
    filters.batches.forEach((batch, index) => {
      params[`batch_${index}`] = batch;
    });
    fragments.push(`c.batch IN (${placeholders.join(", ")})`);
  }

  if (filters.years.length > 0) {
    const yearClauses: string[] = [];
    filters.years.forEach((year, index) => {
      const key = `year_${index}`;
      params[key] = year;
      yearClauses.push(`EXTRACT(YEAR FROM TO_TIMESTAMP(c.launched_at))::INTEGER = @${key}`);
    });
    fragments.push(`(${yearClauses.join(" OR ")})`);
  }

  if (filters.industries.length > 0) {
    const industrySubqueries: string[] = [];
    filters.industries.forEach((industry, index) => {
      const key = `industry_${index}`;
      params[key] = industry;
      industrySubqueries.push(`
        c.industry = @${key}
        OR EXISTS (
          SELECT 1
          FROM json_array_elements_text(c.industries::json) AS i(value)
          WHERE i.value = @${key}
        )
      `);
    });
    fragments.push(`(${industrySubqueries.join(" OR ")})`);
  }

  if (filters.tags.length > 0) {
    const tagClauses: string[] = [];
    filters.tags.forEach((tag, index) => {
      const key = `tag_${index}`;
      params[key] = tag;
      tagClauses.push(
        `EXISTS (SELECT 1 FROM json_array_elements_text(c.tags::json) AS t(value) WHERE t.value = @${key})`,
      );
    });
    fragments.push(`(${tagClauses.join(" OR ")})`);
  }

  if (filters.stages.length > 0) {
    const placeholders = filters.stages.map((_, index) => `@stage_${index}`);
    filters.stages.forEach((stage, index) => {
      params[`stage_${index}`] = stage;
    });
    fragments.push(`c.stage IN (${placeholders.join(", ")})`);
  }

  if (filters.regions.length > 0) {
    const regionClauses: string[] = [];
    filters.regions.forEach((region, index) => {
      const key = `region_${index}`;
      params[key] = region;
      regionClauses.push(
        `EXISTS (SELECT 1 FROM json_array_elements_text(c.regions::json) AS r(value) WHERE r.value = @${key})`,
      );
    });
    fragments.push(`(${regionClauses.join(" OR ")})`);
  }
}

function setToCountRecord(map: Map<string, Set<number>>) {
  return Object.fromEntries([...map.entries()].map(([key, value]) => [key, value.size]));
}

export async function getVendorAnalytics(
  params: SearchParams,
  options: VendorAnalyticsOptions = {},
): Promise<VendorAnalyticsPayload> {
  const queryParams: Record<string, string | number> = {};
  const whereClauses = ["1=1"];
  buildCompanyFilterWhereClause(params.query.trim(), params.filters, queryParams, whereClauses);

  if (options.category) {
    queryParams.vendor_category = options.category;
    whereClauses.push("v.category = @vendor_category");
  }

  const vendorQuery = options.vendorQuery?.trim();
  if (vendorQuery) {
    queryParams.vendor_query = `%${vendorQuery.toLowerCase()}%`;
    whereClauses.push(`
      (
        LOWER(v.canonical_name) LIKE @vendor_query
        OR LOWER(COALESCE(v.domain, '')) LIKE @vendor_query
        OR LOWER(v.category) LIKE @vendor_query
        OR LOWER(v.aliases::text) LIKE @vendor_query
      )
    `);
  }

  if (options.sourceListName) {
    queryParams.source_list_name = options.sourceListName;
    whereClauses.push("c.source_list_name = @source_list_name");
  }

  if (options.relationshipTypes?.length) {
    const placeholders = options.relationshipTypes.map((_, index) => `@relationship_type_${index}`);
    options.relationshipTypes.forEach((type, index) => {
      queryParams[`relationship_type_${index}`] = type;
    });
    whereClauses.push(`cv.relationship_type IN (${placeholders.join(", ")})`);
  }

  const rows = await query<VendorAnalyticsRow>(`
    SELECT
      v.id AS vendor_id,
      v.canonical_name,
      v.domain,
      v.category AS vendor_category,
      cv.company_id,
      cv.relationship_type,
      cv.category AS relationship_category,
      c.source_kind
    FROM company_vendors cv
    INNER JOIN vendors v ON v.id = cv.vendor_id
    INNER JOIN companies c ON c.id = cv.company_id
    WHERE ${whereClauses.join(" AND ")}
  `, queryParams);

  const topN = Math.max(1, Math.min(200, options.topN ?? 12));
  const totalCompanyIds = new Set<number>();
  const vendors = new Map<number, {
    id: number;
    name: string;
    category: string;
    domain: string | null;
    companyIds: Set<number>;
    relationshipCount: number;
    sourceCompanyIds: Map<string, Set<number>>;
  }>();
  const categories = new Map<string, { companyIds: Set<number>; relationshipCount: number }>();
  const sources = new Map<string, { companyIds: Set<number>; relationshipCount: number }>();
  const relationshipTypes = new Map<string, { companyIds: Set<number>; relationshipCount: number }>();

  for (const row of rows) {
    const vendorId = Number(row.vendor_id);
    totalCompanyIds.add(row.company_id);

    const vendor = vendors.get(vendorId) ?? {
      id: vendorId,
      name: row.canonical_name,
      category: row.vendor_category,
      domain: row.domain,
      companyIds: new Set<number>(),
      relationshipCount: 0,
      sourceCompanyIds: new Map<string, Set<number>>(),
    };
    vendor.companyIds.add(row.company_id);
    vendor.relationshipCount += 1;
    const sourceSet = vendor.sourceCompanyIds.get(row.source_kind) ?? new Set<number>();
    sourceSet.add(row.company_id);
    vendor.sourceCompanyIds.set(row.source_kind, sourceSet);
    vendors.set(vendorId, vendor);

    const category = categories.get(row.vendor_category) ?? { companyIds: new Set<number>(), relationshipCount: 0 };
    category.companyIds.add(row.company_id);
    category.relationshipCount += 1;
    categories.set(row.vendor_category, category);

    const source = sources.get(row.source_kind) ?? { companyIds: new Set<number>(), relationshipCount: 0 };
    source.companyIds.add(row.company_id);
    source.relationshipCount += 1;
    sources.set(row.source_kind, source);

    const relationship = relationshipTypes.get(row.relationship_type) ?? { companyIds: new Set<number>(), relationshipCount: 0 };
    relationship.companyIds.add(row.company_id);
    relationship.relationshipCount += 1;
    relationshipTypes.set(row.relationship_type, relationship);
  }

  return {
    totalCompanies: totalCompanyIds.size,
    totalRelationships: rows.length,
    topVendors: [...vendors.values()]
      .sort((left, right) => {
        if (left.companyIds.size !== right.companyIds.size) return right.companyIds.size - left.companyIds.size;
        if (left.relationshipCount !== right.relationshipCount) return right.relationshipCount - left.relationshipCount;
        return left.name.localeCompare(right.name);
      })
      .slice(0, topN)
      .map((vendor) => ({
        id: vendor.id,
        name: vendor.name,
        category: vendor.category,
        domain: vendor.domain,
        companyCount: vendor.companyIds.size,
        relationshipCount: vendor.relationshipCount,
        sourceCounts: setToCountRecord(vendor.sourceCompanyIds),
      })),
    categories: [...categories.entries()]
      .map(([category, value]) => ({
        category,
        companyCount: value.companyIds.size,
        relationshipCount: value.relationshipCount,
      }))
      .sort((left, right) => right.companyCount - left.companyCount || right.relationshipCount - left.relationshipCount),
    sourceKinds: [...sources.entries()]
      .map(([sourceKind, value]) => ({
        sourceKind,
        companyCount: value.companyIds.size,
        relationshipCount: value.relationshipCount,
      }))
      .sort((left, right) => right.companyCount - left.companyCount || left.sourceKind.localeCompare(right.sourceKind)),
    relationshipTypes: [...relationshipTypes.entries()]
      .map(([relationshipType, value]) => ({
        relationshipType,
        companyCount: value.companyIds.size,
        relationshipCount: value.relationshipCount,
      }))
      .sort((left, right) => right.companyCount - left.companyCount || left.relationshipType.localeCompare(right.relationshipType)),
  };
}

/** The most companies a public vendor page lists. The heading still states the full count. */
export const VENDOR_PAGE_LIMIT = 200;
/** Evidence snippets are cut to this many characters: enough to quote, small enough to list hundreds. */
const SNIPPET_CHARS = 280;

type VendorTotalsRow = {
  vendor_id: string | number;
  canonical_name: string;
  domain: string | null;
  vendor_category: string;
  company_count: number;
  relationship_count: number;
};

type VendorCompanyRow = {
  id: number;
  name: string;
  small_logo_thumb_url: string | null;
  one_liner: string | null;
  industry: string | null;
  batch: string | null;
  source_kind: string;
  source_rank: string | number | null;
  relationship_types: string[];
  relationship_type: string;
  source_type: string;
  confidence: string | number;
  evidence_url: string | null;
  evidence_snippet: string | null;
};

/**
 * A vendor with its counts over every company that uses it, and the companies themselves,
 * the notable ones first. Pass `limit: null` for all of them.
 */
export async function getVendorDetail(
  vendorId: number,
  { limit = VENDOR_PAGE_LIMIT }: { limit?: number | null } = {},
): Promise<VendorDetailPayload | null> {
  const params = { vendor_id: vendorId };
  const limitSql = limit === null ? "" : `LIMIT ${Math.max(1, Math.floor(limit))}`;

  const [totals, sources, types, companies] = await Promise.all([
    query<VendorTotalsRow>(`
      SELECT v.id AS vendor_id, v.canonical_name, v.domain, v.category AS vendor_category,
             COUNT(DISTINCT cv.company_id)::int AS company_count, COUNT(*)::int AS relationship_count
      FROM vendors v
      INNER JOIN company_vendors cv ON cv.vendor_id = v.id
      INNER JOIN companies c ON c.id = cv.company_id
      WHERE v.id = @vendor_id
      GROUP BY v.id
    `, params),
    query<{ source_kind: string; count: number }>(`
      SELECT c.source_kind, COUNT(DISTINCT c.id)::int AS count
      FROM company_vendors cv
      INNER JOIN companies c ON c.id = cv.company_id
      WHERE cv.vendor_id = @vendor_id
      GROUP BY c.source_kind
      ORDER BY count DESC, c.source_kind
    `, params),
    query<{ relationship_type: string; count: number }>(`
      SELECT cv.relationship_type, COUNT(*)::int AS count
      FROM company_vendors cv
      INNER JOIN companies c ON c.id = cv.company_id
      WHERE cv.vendor_id = @vendor_id
      GROUP BY cv.relationship_type
      ORDER BY count DESC, cv.relationship_type
    `, params),
    query<VendorCompanyRow>(`
      WITH best AS (
        SELECT DISTINCT ON (cv.company_id)
          cv.company_id, cv.relationship_type, cv.source_type, cv.confidence, cv.evidence_url,
          LEFT(cv.evidence_snippet, ${SNIPPET_CHARS}) AS evidence_snippet
        FROM company_vendors cv
        WHERE cv.vendor_id = @vendor_id
        ORDER BY cv.company_id, (cv.evidence_url IS NOT NULL) DESC, cv.confidence DESC, cv.relationship_type
      ),
      types AS (
        SELECT cv.company_id, ARRAY_AGG(DISTINCT cv.relationship_type ORDER BY cv.relationship_type) AS relationship_types
        FROM company_vendors cv
        WHERE cv.vendor_id = @vendor_id
        GROUP BY cv.company_id
      )
      SELECT c.id, c.name, c.small_logo_thumb_url, c.one_liner, c.industry, c.batch, c.source_kind, c.source_rank,
             t.relationship_types, b.relationship_type, b.source_type, b.confidence, b.evidence_url, b.evidence_snippet
      FROM best b
      INNER JOIN types t ON t.company_id = b.company_id
      INNER JOIN companies c ON c.id = b.company_id
      ORDER BY c.top_company DESC, (c.source_kind = 'yc') DESC, (c.status = 'Active') DESC,
               c.team_size DESC NULLS LAST, c.source_rank ASC NULLS LAST, c.name
      ${limitSql}
    `, params),
  ]);

  const first = totals[0];
  if (!first) {
    return null;
  }

  return {
    vendor: {
      id: Number(first.vendor_id),
      name: first.canonical_name,
      domain: first.domain,
      category: first.vendor_category,
      companyCount: first.company_count,
      relationshipCount: first.relationship_count,
      sourceCounts: Object.fromEntries(sources.map((row) => [row.source_kind, row.count])),
      relationshipTypeCounts: Object.fromEntries(types.map((row) => [row.relationship_type, row.count])),
    },
    companies: companies.map((row) => ({
      id: row.id,
      name: row.name,
      logoUrl: row.small_logo_thumb_url,
      oneLiner: row.one_liner,
      industry: row.industry,
      batch: row.batch,
      sourceKind: row.source_kind,
      sourceRank: row.source_rank === null ? null : Number(row.source_rank),
      relationshipTypes: row.relationship_types,
      evidence: {
        relationshipType: row.relationship_type,
        sourceType: row.source_type,
        confidence: Number(row.confidence),
        url: row.evidence_url,
        snippet: row.evidence_snippet,
      },
    })),
  };
}
