import { buildCompanyLinks } from "../company-links";
import { getCompanyDetail, getSimilarCompanies } from "../company-details";
import { initializeDatabase, isPgVectorReady, parseJsonArray, query, queryOne } from "../db";
import { founderHeadshotUrl } from "../founder-profile";
import { BATCH_ORDER_EXPR, getOrCreateQueryEmbedding } from "../search";
import { parseVectorString } from "../vector-utils";
import type {
  AppliedFilters,
  BreakdownDimension,
  BreakdownOutput,
  CompanyCard,
  CompanyFilterInput,
  CompanyProfileOutput,
  CompanySearchOutput,
  CompanySort,
  FounderCard,
  FounderSearchOutput,
  Relaxation,
} from "./types";

type SqlParams = Record<string, string | number>;

const SEMANTIC_FLOOR = 0.27;
const SEMANTIC_WEIGHT = 0.72;
const KEYWORD_WEIGHT = 0.45;
const MAX_QUERY_TERMS = 6;

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "building", "by", "companies", "company", "for", "founder",
  "founders", "from", "in", "is", "of", "on", "or", "startup", "startups", "that", "the", "to", "with",
  "working", "yc",
]);

// People say "NYC" or "Bay Area"; `all_locations` holds "New York, NY, USA".
const LOCATION_ALIASES: Record<string, string[]> = {
  nyc: ["New York"],
  "new york city": ["New York"],
  ny: ["New York"],
  sf: ["San Francisco"],
  "bay area": [
    "San Francisco", "Palo Alto", "Mountain View", "Oakland", "Berkeley", "San Mateo", "Redwood City",
    "Menlo Park", "Sunnyvale", "San Jose", "South San Francisco", "Santa Clara",
  ],
  "silicon valley": ["Palo Alto", "Mountain View", "Menlo Park", "Sunnyvale", "San Jose", "Santa Clara", "Cupertino"],
  la: ["Los Angeles"],
  uk: ["United Kingdom"],
  us: ["USA"],
  "united states": ["USA"],
};

function cleanList(values: string[] | undefined) {
  return (values ?? []).map((value) => value.trim()).filter(Boolean);
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** "W24", "Winter 2024" or "2024" to the same ordinal BATCH_ORDER_EXPR produces. */
export function batchOrdinal(batch: string | undefined, edge: "from" | "to"): number | null {
  if (!batch) return null;
  const value = batch.trim();
  const named = value.match(/^(Winter|Spring|Summer|Fall)\s+(\d{4})$/i);
  if (named) {
    const season = { winter: 0, spring: 1, summer: 2, fall: 3 }[named[1].toLowerCase()] ?? 0;
    return Number(named[2]) * 4 + season;
  }
  const compact = value.match(/^([WXSF])(\d{2})$/i);
  if (compact) {
    const season = { W: 0, X: 1, S: 2, F: 3 }[compact[1].toUpperCase()] ?? 0;
    return (2000 + Number(compact[2])) * 4 + season;
  }
  const year = value.match(/^(\d{4})$/);
  if (year) {
    return Number(year[1]) * 4 + (edge === "from" ? 0 : 3);
  }
  return null;
}

export function expandLocations(locations: string[] | undefined) {
  const expanded: string[] = [];
  for (const raw of cleanList(locations)) {
    const alias = LOCATION_ALIASES[raw.toLowerCase()];
    if (alias) expanded.push(...alias);
    else expanded.push(raw.replace(/,.*$/, "").trim() || raw);
  }
  return Array.from(new Set(expanded));
}

function buildWhere(filters: CompanyFilterInput, params: SqlParams) {
  const clauses: string[] = ["1=1"];

  const inList = (column: string, key: string, values: string[]) => {
    if (values.length === 0) return;
    const names = values.map((value, index) => {
      params[`${key}_${index}`] = value;
      return `@${key}_${index}`;
    });
    clauses.push(`${column} IN (${names.join(", ")})`);
  };

  const jsonAny = (column: string, key: string, values: string[], extra?: string) => {
    if (values.length === 0) return;
    const parts = values.map((value, index) => {
      params[`${key}_${index}`] = value.toLowerCase();
      const exists = `EXISTS (SELECT 1 FROM json_array_elements_text(${column}::json) AS j(value) WHERE LOWER(j.value) = @${key}_${index})`;
      return extra ? `(${exists} OR LOWER(COALESCE(${extra}, '')) = @${key}_${index})` : exists;
    });
    clauses.push(`(${parts.join(" OR ")})`);
  };

  jsonAny("c.tags", "tag", cleanList(filters.tags));
  jsonAny("c.industries", "industry", cleanList(filters.industries), "c.industry");
  jsonAny("c.regions", "region", cleanList(filters.regions));
  inList("c.batch", "batch", cleanList(filters.batches));
  inList("c.stage", "stage", cleanList(filters.stages));
  inList("c.status", "status", cleanList(filters.statuses));

  const from = batchOrdinal(filters.batchFrom, "from");
  if (from !== null) {
    params.batch_from = from;
    clauses.push(`(${BATCH_ORDER_EXPR}) >= @batch_from`);
  }
  const to = batchOrdinal(filters.batchTo, "to");
  if (to !== null) {
    params.batch_to = to;
    clauses.push(`(${BATCH_ORDER_EXPR}) BETWEEN 0 AND @batch_to`);
  }

  const locations = expandLocations(filters.locations);
  if (locations.length > 0) {
    const parts = locations.map((location, index) => {
      params[`loc_${index}`] = `%${escapeLike(location.toLowerCase())}%`;
      return `LOWER(COALESCE(c.all_locations, '')) LIKE @loc_${index} ESCAPE '\\'`;
    });
    clauses.push(`(${parts.join(" OR ")})`);
  }

  cleanList(filters.tools).forEach((tool, index) => {
    params[`tool_${index}`] = tool.toLowerCase();
    // Spellings of one tool count as the one they were merged into, as on the Explore and tech stack pages.
    clauses.push(`EXISTS (
      SELECT 1 FROM company_vendors cv
      JOIN vendors v ON v.id = cv.vendor_id
      JOIN vendors t ON t.id = COALESCE(v.stack_merged_into, v.id)
      WHERE cv.company_id = c.id AND @tool_${index} IN (LOWER(COALESCE(t.stack_name, '')), LOWER(t.canonical_name))
    )`);
  });

  if (filters.isHiring) clauses.push("c.is_hiring = 1");
  if (filters.topCompany) clauses.push("c.top_company = 1");
  if (filters.ycOnly) clauses.push("c.source_kind = 'yc'");
  if (filters.nonprofit) clauses.push("c.nonprofit = 1");
  if (typeof filters.teamSizeMin === "number") {
    params.team_min = filters.teamSizeMin;
    clauses.push("c.team_size >= @team_min");
  }
  if (typeof filters.teamSizeMax === "number") {
    params.team_max = filters.teamSizeMax;
    clauses.push("c.team_size <= @team_max");
  }

  return clauses.join(" AND ");
}

function queryTerms(text: string) {
  const terms = text
    .toLowerCase()
    .split(/[^a-z0-9+#.-]+/)
    .map((term) => term.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((term) => term.length > 1 && !STOPWORDS.has(term))
    // Light stemming so "robotics" also finds "robots" and "agents" finds "agent".
    .map((term) => (term.length > 5 && term.endsWith("ics") ? term.slice(0, -3) : term.length > 3 && term.endsWith("s") && !term.endsWith("ss") ? term.slice(0, -1) : term));
  return Array.from(new Set(terms)).slice(0, MAX_QUERY_TERMS);
}

/** Per-term field matches, averaged, so "robotics warehouses" is not treated as one phrase. */
function buildKeywordScore(text: string, params: SqlParams) {
  const terms = queryTerms(text);
  if (terms.length === 0) return "0";
  const perTerm = terms.map((term, index) => {
    // Match word starts so "robot" finds "robotics" but "ai" does not find "maintain".
    params[`kw_${index}`] = `(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
    const hit = (expr: string, weight: number) =>
      `CASE WHEN LOWER(COALESCE(${expr}, '')) ~ @kw_${index} THEN ${weight} ELSE 0 END`;
    return `LEAST(1.4, ${[
      hit("c.name", 0.9),
      hit("c.one_liner", 0.5),
      hit("c.tags", 0.45),
      hit("c.industries", 0.3),
      hit("c.long_description", 0.2),
    ].join(" + ")})`;
  });
  return `((${perTerm.join(" + ")}) / ${terms.length}.0)`;
}

function cosine(a: number[], b: number[]) {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return !normA || !normB ? 0 : dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

type RankedRow = {
  id: number;
  kw: number;
  sem: number;
  batch_order: number;
  team_size: number | null;
  name: string;
  score: number;
};

type Ranked = { rows: RankedRow[]; ranking: CompanySearchOutput["ranking"] };

async function embedQuery(text: string): Promise<string | null> {
  try {
    return await getOrCreateQueryEmbedding(text);
  } catch (error) {
    console.warn("[agent] query embedding unavailable, using keyword ranking:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Every company passing the filters (and, with a topic, the relevance floor), best first. */
async function rankCompanies(filters: CompanyFilterInput, sort: CompanySort): Promise<Ranked> {
  await initializeDatabase();
  const params: SqlParams = {};
  const where = buildWhere(filters, params);
  const topic = filters.query?.trim() ?? "";
  const keywordSql = topic ? buildKeywordScore(topic, params) : "0";

  const vectorLiteral = topic ? await embedQuery(topic) : null;
  const pgVector = vectorLiteral ? await isPgVectorReady() : false;
  let semanticSql = "0";
  let vectorSelect = "";
  let join = "";
  if (vectorLiteral && pgVector) {
    params.query_vector = vectorLiteral;
    semanticSql = "COALESCE(1 - (e.vector <=> @query_vector::vector(1536)), 0)";
    join = "LEFT JOIN company_embeddings e ON e.company_id = c.id";
  } else if (vectorLiteral) {
    vectorSelect = ", e.vector AS vector_text";
    join = "LEFT JOIN company_embeddings e ON e.company_id = c.id";
  }

  const raw = await query<{
    id: number;
    kw: number | string;
    sem: number | string;
    batch_order: number | string;
    team_size: number | null;
    name: string;
    vector_text?: string | null;
  }>(
    `
      SELECT c.id, c.name, c.team_size,
        ${keywordSql} AS kw,
        ${semanticSql} AS sem,
        (${BATCH_ORDER_EXPR}) AS batch_order
        ${vectorSelect}
      FROM companies c
      ${join}
      WHERE ${where}
    `,
    params,
  );

  const queryVector = vectorLiteral && !pgVector ? parseVectorString(vectorLiteral) : null;
  let rows: RankedRow[] = raw.map((row) => {
    const kw = Number(row.kw) || 0;
    const sem = queryVector ? cosine(queryVector, parseVectorString(row.vector_text)) : Number(row.sem) || 0;
    return {
      id: Number(row.id),
      kw,
      sem,
      batch_order: Number(row.batch_order),
      team_size: row.team_size,
      name: row.name,
      score: sem * SEMANTIC_WEIGHT + Math.min(kw, 1.4) * KEYWORD_WEIGHT,
    };
  });

  if (topic) {
    rows = rows.filter((row) => row.kw > 0 || row.sem >= SEMANTIC_FLOOR);
  }

  const byName = (a: RankedRow, b: RankedRow) => a.name.localeCompare(b.name);
  const byScore = (a: RankedRow, b: RankedRow) => b.score - a.score || b.batch_order - a.batch_order || byName(a, b);
  const comparators: Record<CompanySort, (a: RankedRow, b: RankedRow) => number> = {
    relevance: topic ? byScore : (a, b) => b.batch_order - a.batch_order || byName(a, b),
    newest: (a, b) => b.batch_order - a.batch_order || byScore(a, b),
    oldest: (a, b) => a.batch_order - b.batch_order || byScore(a, b),
    team_size: (a, b) => (b.team_size ?? -1) - (a.team_size ?? -1) || byScore(a, b),
    name: byName,
  };
  rows.sort(comparators[sort]);

  return { rows, ranking: !topic ? "filters" : vectorLiteral ? "hybrid" : "keyword" };
}

type CompanyRow = {
  id: number;
  name: string;
  slug: string | null;
  small_logo_thumb_url: string | null;
  one_liner: string | null;
  batch: string | null;
  all_locations: string | null;
  industry: string | null;
  tags: string;
  stage: string | null;
  status: string | null;
  team_size: number | null;
  is_hiring: number;
  top_company: number;
  website: string | null;
  url: string | null;
};

const COMPANY_COLUMNS = `
  c.id, c.name, c.slug, c.small_logo_thumb_url, c.one_liner, c.batch, c.all_locations, c.industry,
  c.tags, c.stage, c.status, c.team_size, c.is_hiring, c.top_company, c.website, c.url
`;

function toCompanyCard(row: CompanyRow, score?: number): CompanyCard {
  return {
    id: Number(row.id),
    name: row.name,
    slug: row.slug,
    logoUrl: row.small_logo_thumb_url || null,
    oneLiner: row.one_liner,
    batch: row.batch,
    location: row.all_locations?.trim() || null,
    industry: row.industry,
    tags: parseJsonArray(row.tags).slice(0, 6),
    stage: row.stage,
    status: row.status,
    teamSize: row.team_size,
    isHiring: Boolean(row.is_hiring),
    topCompany: Boolean(row.top_company),
    website: row.website,
    ycUrl: row.url,
    founders: [],
    ...(typeof score === "number" ? { score: Number(score.toFixed(3)) } : {}),
  };
}

/** Full cards for the given ids, in the given order. Unknown ids are dropped. */
export async function hydrateCompanies(ids: number[], scores?: Map<number, number>): Promise<CompanyCard[]> {
  const unique = Array.from(new Set(ids.filter((id) => Number.isInteger(id))));
  if (unique.length === 0) return [];
  await initializeDatabase();
  const idsLiteral = `{${unique.join(",")}}`;
  const [rows, founders] = await Promise.all([
    query<CompanyRow>(`SELECT ${COMPANY_COLUMNS} FROM companies c WHERE c.id = ANY(@ids::int[])`, { ids: idsLiteral }),
    query<{ id: number; company_id: number; full_name: string; title: string | null; image_url: string | null; github_url: string | null; headshot_key: string | null }>(
      `SELECT id, company_id, full_name, title, image_url, github_url, headshot_key
       FROM founders WHERE company_id = ANY(@ids::int[]) AND is_active ORDER BY id ASC`,
      { ids: idsLiteral },
    ),
  ]);
  const byId = new Map(rows.map((row) => [Number(row.id), toCompanyCard(row, scores?.get(Number(row.id)))]));
  for (const founder of founders) {
    const card = byId.get(Number(founder.company_id));
    if (!card || card.founders.length >= 4) continue;
    card.founders.push({
      id: Number(founder.id),
      name: founder.full_name,
      title: founder.title,
      avatarUrl: founderHeadshotUrl(founder),
    });
  }
  return unique.map((id) => byId.get(id)).filter((card): card is CompanyCard => Boolean(card));
}

function appliedFilters(filters: CompanyFilterInput, sort?: CompanySort): AppliedFilters {
  const out: AppliedFilters = {};
  for (const [key, value] of Object.entries(filters) as Array<[keyof CompanyFilterInput, unknown]>) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    (out as Record<string, unknown>)[key] = value;
  }
  if (sort && sort !== "relevance") out.sort = sort;
  return out;
}

/**
 * When nothing matches, count what each single filter is costing. The agent uses this to
 * widen the search deliberately instead of guessing which constraint to drop.
 */
async function findRelaxations(filters: CompanyFilterInput): Promise<Relaxation[]> {
  const active = Object.keys(appliedFilters(filters)) as Array<keyof CompanyFilterInput>;
  if (active.length < 2) return [];
  const counts = await Promise.all(
    active.map(async (dropped) => {
      const rest: CompanyFilterInput = { ...filters, [dropped]: undefined };
      const { rows } = await rankCompanies(rest, "relevance");
      return { dropped, total: rows.length };
    }),
  );
  return counts.filter((entry) => entry.total > 0).sort((a, b) => a.total - b.total);
}

export async function searchCompanies(
  filters: CompanyFilterInput,
  options: { sort?: CompanySort; limit?: number } = {},
): Promise<CompanySearchOutput> {
  const sort = options.sort ?? "relevance";
  const limit = Math.min(60, Math.max(1, options.limit ?? 12));
  const { rows, ranking } = await rankCompanies(filters, sort);
  const top = rows.slice(0, limit);
  const companies = await hydrateCompanies(
    top.map((row) => row.id),
    ranking === "filters" ? undefined : new Map(top.map((row) => [row.id, row.score])),
  );
  return {
    total: rows.length,
    returned: companies.length,
    ranking,
    filters: appliedFilters(filters, sort),
    companies,
    ...(rows.length === 0 ? { relaxations: await findRelaxations(filters) } : {}),
  };
}

type FounderRow = {
  id: number;
  company_id: number;
  full_name: string;
  title: string | null;
  bio: string | null;
  linkedin_url: string | null;
  twitter_url: string | null;
  github_url: string | null;
  personal_site_url: string | null;
  image_url: string | null;
  headshot_key: string | null;
  is_active: boolean;
  current_position: string | null;
  background: unknown;
  followers: number | null;
  top_languages: unknown;
};

const FOUNDER_COLUMNS = `
  f.id, f.company_id, f.full_name, f.title, f.bio, f.linkedin_url, f.twitter_url, f.github_url,
  f.personal_site_url, f.image_url, f.headshot_key, f.is_active, f.current_position, f.background, g.followers, g.top_languages
`;

function namesFrom(value: unknown, key: string, limit: number) {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>)[key] : null))
    .filter((name): name is string => typeof name === "string" && name.trim().length > 0)
    .slice(0, limit);
}

function toFounderCard(row: FounderRow, company: CompanyCard): FounderCard {
  const background = row.background && typeof row.background === "object" ? (row.background as Record<string, unknown>) : {};
  return {
    id: Number(row.id),
    name: row.full_name,
    title: row.title,
    bio: row.bio ? row.bio.slice(0, 420) : typeof background.summary === "string" ? background.summary.slice(0, 420) : null,
    avatarUrl: founderHeadshotUrl(row),
    isActive: row.is_active !== false,
    currentPosition: row.current_position,
    linkedinUrl: row.linkedin_url,
    twitterUrl: row.twitter_url,
    githubUrl: row.github_url,
    siteUrl: row.personal_site_url,
    githubFollowers: row.followers,
    githubLanguages: namesFrom(row.top_languages, "language", 3),
    previousCompanies: namesFrom(background.previous_companies, "name", 4),
    education: namesFrom(background.education, "school", 2),
    company: {
      id: company.id,
      name: company.name,
      logoUrl: company.logoUrl,
      oneLiner: company.oneLiner,
      batch: company.batch,
      location: company.location,
      industry: company.industry,
      isHiring: company.isHiring,
    },
  };
}

function hasCompanyConstraint(filters: CompanyFilterInput) {
  return Object.keys(appliedFilters(filters)).length > 0;
}

export async function searchFounders(
  filters: CompanyFilterInput,
  options: {
    founderQuery?: string;
    formerEmployer?: string;
    school?: string;
    includeFormerFounders?: boolean;
    hasGithub?: boolean;
    limit?: number;
  } = {},
): Promise<FounderSearchOutput> {
  await initializeDatabase();
  const limit = Math.min(40, Math.max(1, options.limit ?? 12));
  const founderQuery = options.founderQuery?.trim() ?? "";
  const constrained = hasCompanyConstraint(filters);

  // Rank companies first: a founder is relevant to a market because their company is.
  const ranked = constrained ? (await rankCompanies(filters, "relevance")).rows : [];
  const companyIds = ranked.slice(0, filters.query ? 80 : 600).map((row) => row.id);
  if (constrained && companyIds.length === 0) {
    return {
      totalFounders: 0,
      returned: 0,
      companiesMatched: 0,
      companiesWithoutFounders: 0,
      filters: { ...appliedFilters(filters), ...(founderQuery ? { founderQuery } : {}) },
      founders: [],
      relaxations: await findRelaxations(filters),
    };
  }

  const params: SqlParams = {};
  const clauses: string[] = ["1=1"];
  if (constrained) {
    params.ids = `{${companyIds.join(",")}}`;
    clauses.push("f.company_id = ANY(@ids::int[])");
  }
  if (options.hasGithub) clauses.push("COALESCE(f.github_url, '') <> ''");
  if (!options.includeFormerFounders) clauses.push("f.is_active");
  const experienceFilter = (kind: "work" | "education", value: string | undefined, key: string) => {
    const term = value?.trim().toLowerCase();
    if (!term) return;
    params[key] = `%${escapeLike(term)}%`;
    // Structured history first; the bio text catches founders not yet extracted.
    clauses.push(
      `(EXISTS (SELECT 1 FROM founder_experiences e WHERE e.founder_id = f.id AND e.kind = '${kind}'` +
        (kind === "work" ? " AND NOT e.is_current" : "") +
        ` AND LOWER(e.organization) LIKE @${key} ESCAPE '\\')` +
        ` OR (NOT EXISTS (SELECT 1 FROM founder_experiences e WHERE e.founder_id = f.id) AND LOWER(COALESCE(f.bio, '')) LIKE @${key} ESCAPE '\\'))`,
    );
  };
  experienceFilter("work", options.formerEmployer, "former_employer");
  experienceFilter("education", options.school, "school");
  queryTerms(founderQuery).forEach((term, index) => {
    params[`fq_${index}`] = `%${escapeLike(term)}%`;
    clauses.push(`LOWER(CONCAT_WS(' ', f.full_name, f.title, f.bio, f.background::text, g.bio, g.company)) LIKE @fq_${index} ESCAPE '\\'`);
  });

  const rows = await query<FounderRow>(
    `
      SELECT ${FOUNDER_COLUMNS}
      FROM founders f
      LEFT JOIN founder_github g ON g.founder_id = f.id
      WHERE ${clauses.join(" AND ")}
      ORDER BY f.company_id, f.id
      LIMIT 2000
    `,
    params,
  );

  const rank = new Map(companyIds.map((id, index) => [id, index]));
  rows.sort((a, b) => {
    const left = rank.get(Number(a.company_id)) ?? Number.MAX_SAFE_INTEGER;
    const right = rank.get(Number(b.company_id)) ?? Number.MAX_SAFE_INTEGER;
    return left - right || (b.followers ?? 0) - (a.followers ?? 0) || Number(a.id) - Number(b.id);
  });

  const page = rows.slice(0, limit);
  const companies = await hydrateCompanies(page.map((row) => Number(row.company_id)));
  const companyById = new Map(companies.map((company) => [company.id, company]));
  const founders = page
    .map((row) => {
      const company = companyById.get(Number(row.company_id));
      return company ? toFounderCard(row, company) : null;
    })
    .filter((card): card is FounderCard => Boolean(card));

  const companiesWithFounders = new Set(rows.map((row) => Number(row.company_id)));
  // Without a person filter, a matched company with no rows has no founder profiles at all.
  const personFiltered = Boolean(founderQuery) || Boolean(options.hasGithub) || Boolean(options.formerEmployer) || Boolean(options.school);
  const unprofiledIds =
    constrained && !personFiltered ? companyIds.filter((id) => !companiesWithFounders.has(id)).slice(0, 12) : [];
  const unprofiledCompanies = unprofiledIds.length > 0 ? await hydrateCompanies(unprofiledIds) : [];
  return {
    ...(unprofiledCompanies.length > 0 ? { unprofiledCompanies } : {}),
    totalFounders: rows.length,
    returned: founders.length,
    companiesMatched: constrained ? companyIds.length : companiesWithFounders.size,
    companiesWithoutFounders: constrained ? companyIds.filter((id) => !companiesWithFounders.has(id)).length : 0,
    filters: {
      ...appliedFilters(filters),
      ...(founderQuery ? { founderQuery } : {}),
      ...(options.hasGithub ? { hasGithub: true } : {}),
      ...(options.formerEmployer ? { formerEmployer: options.formerEmployer } : {}),
      ...(options.school ? { school: options.school } : {}),
    },
    founders,
  };
}

export async function hydrateFounders(ids: number[]): Promise<FounderCard[]> {
  const unique = Array.from(new Set(ids.filter((id) => Number.isInteger(id))));
  if (unique.length === 0) return [];
  await initializeDatabase();
  const rows = await query<FounderRow>(
    `SELECT ${FOUNDER_COLUMNS} FROM founders f LEFT JOIN founder_github g ON g.founder_id = f.id
     WHERE f.id = ANY(@ids::bigint[])`,
    { ids: `{${unique.join(",")}}` },
  );
  const companies = await hydrateCompanies(rows.map((row) => Number(row.company_id)));
  const companyById = new Map(companies.map((company) => [company.id, company]));
  const byId = new Map<number, FounderCard>();
  for (const row of rows) {
    const company = companyById.get(Number(row.company_id));
    if (company) byId.set(Number(row.id), toFounderCard(row, company));
  }
  return unique.map((id) => byId.get(id)).filter((card): card is FounderCard => Boolean(card));
}

function batchSortValue(label: string) {
  return batchOrdinal(label, "from") ?? -1;
}

export async function breakdownCompanies(
  filters: CompanyFilterInput,
  dimension: BreakdownDimension,
  options: { limit?: number; title?: string } = {},
): Promise<BreakdownOutput> {
  const { rows: ranked } = await rankCompanies(filters, "relevance");
  const ids = ranked.map((row) => row.id);
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const rows = await query<{
      batch: string | null;
      tags: string;
      industry: string | null;
      all_locations: string | null;
      stage: string | null;
      status: string | null;
    }>(
      `SELECT batch, tags, industry, all_locations, stage, status FROM companies WHERE id = ANY(@ids::int[])`,
      { ids: `{${ids.join(",")}}` },
    );
    const bump = (label: string | null | undefined) => {
      const key = label?.trim();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    for (const row of rows) {
      if (dimension === "batch") bump(row.batch);
      else if (dimension === "year") bump(row.batch?.match(/\d{4}/)?.[0]);
      else if (dimension === "industry") bump(row.industry);
      else if (dimension === "stage") bump(row.stage);
      else if (dimension === "status") bump(row.status);
      else if (dimension === "tag") parseJsonArray(row.tags).forEach(bump);
      else if (dimension === "location") {
        // "San Francisco, CA, USA; Remote" counts once for its first, physical location.
        bump(row.all_locations?.split(";")[0]?.split(",").slice(0, 2).join(",").trim());
      }
    }
  }

  const chronological = dimension === "batch" || dimension === "year";
  const limit = Math.min(40, Math.max(3, options.limit ?? (chronological ? 40 : 12)));
  if (dimension === "year" && counts.size > 0) {
    // A year with no companies is a zero, not a gap: without it the line jumps across it.
    const years = [...counts.keys()].map(Number).filter(Number.isFinite);
    for (let year = Math.min(...years); year <= Math.max(...years); year += 1) {
      if (!counts.has(String(year))) counts.set(String(year), 0);
    }
  }
  let entries = [...counts.entries()];
  if (chronological) {
    entries.sort((a, b) => batchSortValue(a[0]) - batchSortValue(b[0]));
    entries = entries.slice(-limit);
  } else {
    entries.sort((a, b) => b[1] - a[1]);
    entries = entries.slice(0, limit);
  }

  const total = ids.length;
  return {
    title: options.title?.trim() || `Companies by ${dimension}`,
    dimension,
    chart: chronological ? "line" : "bar",
    totalCompanies: total,
    filters: appliedFilters(filters),
    rows: entries.map(([label, count]) => ({ label, count, share: total ? Number((count / total).toFixed(4)) : 0 })),
  };
}

export async function getCompanyProfile(lookup: string | number): Promise<CompanyProfileOutput> {
  await initializeDatabase();
  const text = String(lookup).trim();
  const numeric = /^\d+$/.test(text);
  const match = await queryOne<{ id: number }>(
    numeric
      ? "SELECT id FROM companies WHERE id = @value LIMIT 1"
      : `SELECT id FROM companies
         WHERE LOWER(slug) = LOWER(@value) OR LOWER(name) = LOWER(@value)
         ORDER BY top_company DESC, team_size DESC NULLS LAST LIMIT 1`,
    { value: numeric ? Number(text) : text },
  );
  if (!match) return { found: false, lookup: text };

  const id = Number(match.id);
  const [detail, cards, founderRows, similarRaw] = await Promise.all([
    getCompanyDetail(id),
    hydrateCompanies([id]),
    query<FounderRow>(
      `SELECT ${FOUNDER_COLUMNS} FROM founders f LEFT JOIN founder_github g ON g.founder_id = f.id
       WHERE f.company_id = @id ORDER BY f.is_active DESC, f.id ASC LIMIT 8`,
      { id },
    ),
    getSimilarCompanies(id).catch(() => []),
  ]);
  const card = cards[0];
  if (!detail || !card) return { found: false, lookup: text };

  const links = buildCompanyLinks({
    website: detail.website,
    ycUrl: detail.url,
    snapshotWebsiteUrl: detail.website_url,
    contentMarkdown: detail.content_markdown,
    ownLinks: detail.site_links,
  }).slice(0, 8);
  const similar = await hydrateCompanies((similarRaw as Array<{ id: number }>).slice(0, 6).map((row) => Number(row.id)));

  return {
    found: true,
    company: {
      ...card,
      longDescription: detail.long_description,
      industries: detail.industries,
      regions: detail.regions,
      launchedYear: detail.launched_year,
      foundedYear: detail.founded && !detail.founded.approximate ? detail.founded.year : null,
      funding: detail.funding,
      links: links.map((link) => ({ label: link.label, url: link.url, kind: link.kind })),
    },
    founders: founderRows.map((row) => toFounderCard(row, card)),
    vendors: detail.vendors.slice(0, 12).map((vendor) => ({ name: vendor.name, category: vendor.category.label, domain: vendor.domain })),
    similar,
  };
}

/** Ids matching a filter set, for tools (vendors, graph) that work on a company scope. */
export async function matchingCompanyIds(filters: CompanyFilterInput, limit: number) {
  const { rows } = await rankCompanies(filters, "relevance");
  return { total: rows.length, ids: rows.slice(0, limit).map((row) => row.id), filters: appliedFilters(filters) };
}
