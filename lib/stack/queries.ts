import { query as rawQuery, queryOne as rawQueryOne } from "../db";
import { looksLikePageCode } from "../page-code";
import { ensureSlugTable } from "./slugs";
import { companyRows } from "./company-rows";
import { ABOUT_COLUMNS, ABOUT_JOINS, MAKERS_SQL, aboutOf, makerOf, type AboutRow } from "./about";
import type { EvidenceKind } from "./evidence-kinds";
import { PROVIDERS, STACK_CATEGORIES, type StackCategory } from "./providers";
import { COMPANY_SOURCES } from "./portfolios";
import { SECTORS, sectorLabel } from "./sectors";
import { buildFoundingChart, type YearRow } from "./founding-years";
import { HOST_OF, sameBusinessDomains } from "./domains";
import { GAP_MIN_COMPANIES, generationYears, type GapVendor, type Generations } from "./explore";
import { PAIR_MIN_SHARED, type PairedVendor } from "./pairing";
import { OVERLAP_MIN_SHARED, OVERLAP_MIN_TOOLS, TYPED_MIN_SHARED, TYPED_MIN_TOOLS, TYPED_MIN_TOTAL, rankOverlap, type OverlapCandidate } from "./overlap";

// Page queries read stack_slugs, which the site creates itself if no worker has migrated yet.
type Params = Parameters<typeof rawQuery>[1];
export async function query<T extends Record<string, unknown>>(text: string, params?: Params) { await ensureSlugTable(); return rawQuery<T>(text, params); }
export async function queryOne<T extends Record<string, unknown>>(text: string, params?: Params) { await ensureSlugTable(); return rawQueryOne<T>(text, params); }
/** The current readable address of the row aliased `alias`, or NULL until the worker assigns one. */
const slugOf = (kind: "company" | "vendor", alias: string) => `(SELECT s.slug FROM stack_slugs s WHERE s.kind = '${kind}' AND s.entity_id = ${alias}.id AND s.current)`;
export const C_SLUG = `${slugOf("company", "c")} AS slug`;
export const V_SLUG = `${slugOf("vendor", "v")} AS slug`;
// A vendor is shown under its plain name where the stored one carries a legal form.
export const V_NAME = "COALESCE(v.stack_name, v.canonical_name)";

export type Cohort = { id: string; label: string; companies: number; kind: "list" | "sector" | "tool" };
/** `category` is the main one, which rankings count a vendor under; `also` holds any others it belongs to. */
export type VendorRow = { id: number; name: string; slug: string | null; domain: string | null; category: StackCategory; also: StackCategory[]; companies: number };
export type CompanyRef = { id: number; name: string; slug: string | null; website: string | null };
export type Evidence = { kind: EvidenceKind; url: string | null; text: string | null; confidence: number; seenAt: string };
export { EVIDENCE_LABEL, type EvidenceKind } from "./evidence-kinds";

// Sources predating this site, plus rankings and portfolios it adds.
const COHORT_LABEL: Record<string, string> = {
  forbes_ai50: "Forbes AI 50", forbes_cloud100: "Forbes Cloud 100", linkedin: "LinkedIn Top Startups", cnbc: "CNBC Disruptor 50", fortune: "Fortune AI Innovators",
  ...Object.fromEntries(COMPANY_SOURCES.filter((source) => source.kind === "portfolio").map((source) => [source.id, source.title.replace(" portfolio", "")])),
};
const COHORT_ORDER = Object.keys(COHORT_LABEL);

// Cohort ids only ever reach SQL as bound parameters.
const COHORT_FILTER = `(@cohort = 'all' OR (@cohort = 'yc' AND c.source_kind = 'yc') OR EXISTS (
  SELECT 1 FROM company_list_memberships lm JOIN company_list_sources ls ON ls.url = lm.source_url
  WHERE lm.company_id = c.id AND ls.publisher = @cohort)
  OR (@cohort LIKE 'sector:%' AND EXISTS (SELECT 1 FROM stack_company_sectors cs WHERE cs.company_id = c.id AND cs.sector = substr(@cohort, 8))))`;
export const PROMINENCE = "(SELECT COUNT(DISTINCT source_url) FROM company_list_memberships lm WHERE lm.company_id = c.id)";

export function validCohort(value: string | string[] | undefined) {
  if (typeof value !== "string") return "all";
  // A cohort is a list a company appears on, or "sector:<id>" for what the company does.
  if (value.startsWith("sector:")) return sectorLabel(value.slice(7)) ? value : "all";
  return value === "yc" || value in COHORT_LABEL ? value : "all";
}
export const categoryById = (id: string) => STACK_CATEGORIES.find((category) => category.id === id) ?? null;

export async function getCohorts(): Promise<Cohort[]> {
  const rows = await query<{ id: string; n: number }>(`
    SELECT ls.publisher AS id, COUNT(DISTINCT e.company_id)::int AS n FROM stack_edges e
    JOIN company_list_memberships lm ON lm.company_id = e.company_id JOIN company_list_sources ls ON ls.url = lm.source_url GROUP BY 1
    UNION ALL SELECT 'yc', COUNT(DISTINCT e.company_id)::int FROM stack_edges e JOIN companies c ON c.id = e.company_id WHERE c.source_kind = 'yc'
    UNION ALL SELECT 'all', COUNT(DISTINCT company_id)::int FROM stack_edges
    UNION ALL SELECT 'sector:' || cs.sector, COUNT(DISTINCT e.company_id)::int FROM stack_edges e JOIN stack_company_sectors cs ON cs.company_id = e.company_id GROUP BY 1`);
  const counts = new Map(rows.map((row) => [row.id, row.n]));
  const sectors = [...counts.keys()].filter((id) => id.startsWith("sector:")).map((id) => ({ id, label: sectorLabel(id.slice(7)) ?? "", kind: id.startsWith("sector:tool:") ? "tool" as const : "sector" as const }))
    .filter((item) => item.label).sort((a, b) => Number(a.kind === "tool") - Number(b.kind === "tool") || SECTORS.findIndex((x) => `sector:${x.id}` === a.id) - SECTORS.findIndex((x) => `sector:${x.id}` === b.id) || a.label.localeCompare(b.label));
  const lists = [{ id: "all", label: "All companies" }, { id: "forbes_ai50", label: COHORT_LABEL.forbes_ai50 }, { id: "forbes_cloud100", label: COHORT_LABEL.forbes_cloud100 },
    { id: "yc", label: "Y Combinator" }, ...COHORT_ORDER.filter((id) => !id.startsWith("forbes_")).map((id) => ({ id, label: COHORT_LABEL[id] }))]
    .map((cohort) => ({ ...cohort, kind: "list" as const }));
  return [...lists, ...sectors].map((cohort) => ({ ...cohort, companies: counts.get(cohort.id) ?? 0 })).filter((cohort) => cohort.companies > 0);
}

/** Vendors ranked by distinct companies with public evidence. A category holds the vendors whose main one it is. */
export async function getVendors(cohort: string, category: string | null = null) {
  const rows = await query<{ id: string; name: string; slug: string | null; domain: string | null; category: StackCategory; also: StackCategory[]; companies: number }>(`
    SELECT v.id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, v.stack_also AS also, COUNT(DISTINCT e.company_id)::int AS companies
    FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id
    WHERE v.stack_category IS NOT NULL AND (@category::text IS NULL OR v.stack_category = @category) AND ${COHORT_FILTER}
    GROUP BY v.id ORDER BY companies DESC, ${V_NAME}`, { cohort, category });
  return rows.map((row): VendorRow => ({ ...row, id: Number(row.id) }));
}

/** The most widely listed companies behind each vendor, for the category page. */
export async function getVendorExamples(cohort: string, category: string, perVendor: number) {
  const rows = await query<{ vendor_id: string; id: number; name: string; slug: string | null; website: string | null }>(`
    SELECT vendor_id, id, name, slug, website FROM (
      SELECT x.vendor_id, c.id, c.name, ${C_SLUG}, c.website, ROW_NUMBER() OVER (PARTITION BY x.vendor_id ORDER BY ${PROMINENCE} DESC, x.confidence DESC, c.name) AS position
      FROM (SELECT e.vendor_id, e.company_id, MAX(e.confidence) AS confidence FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id
            WHERE v.stack_category = @category GROUP BY 1, 2) x
      JOIN companies c ON c.id = x.company_id WHERE ${COHORT_FILTER}) ranked
    WHERE position <= @limit ORDER BY vendor_id, position`, { cohort, category, limit: perVendor });
  const examples = new Map<number, CompanyRef[]>();
  for (const row of rows) examples.set(Number(row.vendor_id), [...(examples.get(Number(row.vendor_id)) ?? []), { id: row.id, name: row.name, slug: row.slug, website: row.website }]);
  return examples;
}

/** The companies using a vendor, best known first. The id settles ties, so the list can be read in parts. */
async function vendorCompanies(id: number) {
  return groupEvidence(await query<{ id: number; name: string; slug: string | null; website: string | null; one_liner: string | null; kind: EvidenceKind; confidence: string; evidence_url: string | null; evidence_text: string | null; last_seen_at: Date; prominence: number }>(`
    SELECT c.id, c.name, ${C_SLUG}, c.website, c.one_liner, e.kind, e.confidence, e.evidence_url, e.evidence_text, e.last_seen_at, ${PROMINENCE}::int AS prominence
    FROM stack_edges e JOIN companies c ON c.id = e.company_id WHERE e.vendor_id = @id
    ORDER BY prominence DESC, c.name, c.id, e.confidence DESC`, { id }));
}

/** The company list of a vendor page as rows, for reading on past the ones in the page. */
export async function getVendorCompanyRows(vendorId: number) {
  const [companies, { byCompany }] = await Promise.all([vendorCompanies(vendorId), getCompanyTags(vendorId)]);
  return companyRows(companies, byCompany);
}

export async function getVendor(requested: number) {
  // A merged spelling answers as the vendor it was folded into.
  const id = Number((await queryOne<{ id: string }>("SELECT COALESCE(stack_merged_into, id) AS id FROM vendors WHERE id = @requested", { requested }))?.id ?? requested);
  const vendor = await queryOne<{ id: string; name: string; slug: string | null; domain: string | null; category: StackCategory | null; also: StackCategory[]; checked_at: Date | null }>(`
    SELECT v.id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, v.stack_also AS also, r.checked_at
    FROM vendors v LEFT JOIN stack_provider_runs r ON r.vendor_id = v.id WHERE v.id = @id`, { id });
  if (!vendor) return null;
  const [companies, paired, unlinked, asCompany, makers] = await Promise.all([
    vendorCompanies(id),
    // Shared companies, not similarity: both counts are shown so the reader can judge.
    query<{ id: string; name: string; slug: string | null; domain: string | null; category: StackCategory; companies: number }>(`
      SELECT v.id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, COUNT(DISTINCT b.company_id)::int AS companies
      FROM (SELECT DISTINCT company_id FROM stack_edges WHERE vendor_id = @id) a JOIN stack_edges b ON b.company_id = a.company_id AND b.vendor_id <> @id
      JOIN vendors v ON v.id = b.vendor_id WHERE v.stack_category IS NOT NULL GROUP BY v.id HAVING COUNT(DISTINCT b.company_id) >= 2
      ORDER BY companies DESC, ${V_NAME} LIMIT 12`, { id }),
    query<{ name: string; url: string }>(`SELECT MIN(customer_name) AS name, MIN(evidence_url) AS url FROM stack_customer_evidence
      WHERE vendor_id = @id AND kind = 'case_study' AND company_id IS NULL AND resolution <> 'unidentified' GROUP BY LOWER(customer_name) ORDER BY 1`, { id }),
    // The same business as a customer: a company at this vendor's domain with a stack of its own.
    vendor.domain ? queryOne<CompanyRef & { tools: number }>(`SELECT c.id, c.name, ${C_SLUG}, c.website, COUNT(DISTINCT e.vendor_id)::int AS tools FROM companies c JOIN stack_edges e ON e.company_id = c.id
      WHERE ${HOST_OF("c.website")} = ANY(string_to_array(@domains, ',')) GROUP BY c.id ORDER BY tools DESC, c.id LIMIT 1`, { domains: sameBusinessDomains(vendor.domain).join(",") }) : null,
    vendor.domain ? query<AboutRow>(MAKERS_SQL, { domains: sameBusinessDomains(vendor.domain).join(",") }) : [],
  ]);
  const maker = makerOf(vendor.name, makers);
  return { ...vendor, id, about: maker ? aboutOf(maker) : null, companies, paired: paired.map((row) => ({ ...row, id: Number(row.id) })), unlinked, asCompany };
}

export function groupEvidence<T extends { id: number; kind: EvidenceKind; confidence: string; evidence_url: string | null; evidence_text: string | null; last_seen_at: Date }>(rows: T[]) {
  const grouped = new Map<number, Omit<T, "kind" | "confidence" | "evidence_url" | "evidence_text" | "last_seen_at"> & { evidence: Evidence[] }>();
  for (const { kind, confidence, evidence_url, evidence_text, last_seen_at, ...rest } of rows) {
    const entry = grouped.get(rest.id as number) ?? { ...rest, evidence: [] };
    entry.evidence.push({ kind, url: evidence_url, text: evidence_text && looksLikePageCode(evidence_text) ? null : evidence_text, confidence: Number(confidence), seenAt: last_seen_at.toISOString() });
    grouped.set(rest.id as number, entry);
  }
  return [...grouped.values()];
}

export async function getStack(companyId: number) {
  const rows = await query<{ id: number; name: string; slug: string | null; domain: string | null; category: StackCategory | null; also: StackCategory[]; kind: EvidenceKind; confidence: string; evidence_url: string | null; evidence_text: string | null; last_seen_at: Date }>(`
    SELECT v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, v.stack_also AS also, e.kind, e.confidence, e.evidence_url, e.evidence_text, e.last_seen_at
    FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id WHERE e.company_id = @companyId ORDER BY ${V_NAME}, e.confidence DESC`, { companyId });
  return groupEvidence(rows);
}

export async function getCompany(id: number) {
  const company = await queryOne<CompanyRef & { batch: string | null } & AboutRow>(
    `SELECT c.id, c.name, ${C_SLUG}, c.website, c.batch, ${ABOUT_COLUMNS} FROM companies c ${ABOUT_JOINS} WHERE c.id = @id`, { id });
  if (!company) return null;
  const [stack, sectorRows, lists, asVendor, similar, includes] = await Promise.all([
    getStack(id),
    query<{ sector: string }>("SELECT sector FROM stack_company_sectors WHERE company_id = @id", { id }),
    query<{ title: string; url: string; rank: number | null }>(`SELECT DISTINCT ls.title, ls.url, lm.rank FROM company_list_memberships lm JOIN company_list_sources ls ON ls.url = lm.source_url
      WHERE lm.company_id = @id AND ls.url LIKE 'http%' AND ls.title IS NOT NULL ORDER BY ls.title`, { id }),
    company.website ? queryOne<{ id: number; slug: string | null; companies: number }>(`SELECT v.id::int AS id, ${V_SLUG}, COUNT(DISTINCT e.company_id)::int AS companies FROM vendors v JOIN stack_edges e ON e.vendor_id = v.id
      WHERE v.domain = ANY(string_to_array(@domains, ',')) GROUP BY v.id ORDER BY companies DESC LIMIT 1`, { domains: sameBusinessDomains(company.website).join(",") }) : null,
    query<CompanyRef & { shared: number }>(`SELECT c.id, c.name, ${C_SLUG}, c.website, COUNT(DISTINCT b.vendor_id)::int AS shared FROM (SELECT DISTINCT vendor_id FROM stack_edges WHERE company_id = @id) a
      JOIN stack_edges b ON b.vendor_id = a.vendor_id AND b.company_id <> @id JOIN companies c ON c.id = b.company_id
      GROUP BY c.id HAVING COUNT(DISTINCT b.vendor_id) >= 2 ORDER BY shared DESC, c.name LIMIT 8`, { id }),
    // Companies whose evidence is counted here: bought or renamed, their sites now lead to this one.
    query<{ name: string; website: string | null }>("SELECT c.name, c.website FROM stack_company_links l JOIN companies c ON c.id = l.company_id WHERE l.target_id = @id AND LOWER(c.name) <> LOWER(@name) ORDER BY c.name", { id, name: company.name }),
  ]);
  // Tool sectors first: "sells vector databases" says more than "AI".
  const sectors = sectorRows.map((row) => ({ id: row.sector, label: sectorLabel(row.sector) })).filter((row): row is { id: string; label: string } => Boolean(row.label))
    .sort((a, b) => Number(b.id.startsWith("tool:")) - Number(a.id.startsWith("tool:")) || SECTORS.findIndex((x) => x.id === a.id) - SECTORS.findIndex((x) => x.id === b.id));
  return { id: company.id, name: company.name, slug: company.slug, website: company.website, batch: company.batch, about: aboutOf(company), stack, sectors, lists, asVendor, similar, includes };
}

export async function getMostDocumented(cohort: string, limit: number) {
  return query<CompanyRef & { vendors: number; categories: number }>(`SELECT c.id, c.name, ${C_SLUG}, c.website, COUNT(DISTINCT e.vendor_id)::int AS vendors, COUNT(DISTINCT v.stack_category)::int AS categories FROM stack_edges e JOIN companies c ON c.id = e.company_id
    JOIN vendors v ON v.id = e.vendor_id WHERE v.stack_category IS NOT NULL AND ${COHORT_FILTER} GROUP BY c.id ORDER BY vendors DESC, c.name LIMIT @limit`, { cohort, limit });
}

export async function getCompanies(ids: number[]) {
  if (!ids.length) return [];
  const rows = await query<CompanyRef>(`SELECT c.id, c.name, ${C_SLUG}, c.website FROM companies c WHERE c.id IN (${ids.map((_, i) => `@id${i}`).join(", ")})`, Object.fromEntries(ids.map((id, i) => [`id${i}`, id])));
  return ids.map((id) => rows.find((row) => row.id === id)).filter((row): row is CompanyRef => Boolean(row));
}

export type SearchLink = { type: "link"; kind: "compare" | "find" | "category"; label: string; href: string; meta: string };
export type SearchHit = { type: "company" | "vendor"; id: number; name: string; slug: string | null; domain: string | null; count: number; category: string | null };
/** Tools and companies whose name starts with the text, or has a word that does. `only` narrows to one kind. */
export async function searchGraph(text: string, only: SearchHit["type"] | null = null, skip: (tool: SearchHit) => boolean = () => false): Promise<SearchHit[]> {
  const term = text.trim().toLowerCase().slice(0, 60);
  if (!term) return [];
  const like = `${term.replace(/[\\%_]/g, "\\$&")}%`;
  // Searching everything keeps the best few of each kind, so a common prefix cannot fill the list with one kind.
  // More are read than shown, so skipped names do not leave gaps.
  const most = only ? 12 : 6;
  const hits = await query<SearchHit>(`SELECT type, id, name, slug, domain, count, category FROM (
    SELECT hits.*, ROW_NUMBER() OVER (PARTITION BY type ORDER BY (LOWER(name) = @term) DESC, count DESC, name) AS position FROM (
      SELECT 'vendor' AS type, v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, COUNT(DISTINCT e.company_id)::int AS count, v.stack_category AS category FROM vendors v JOIN stack_edges e ON e.vendor_id = v.id
        WHERE (LOWER(${V_NAME}) LIKE @like OR LOWER(${V_NAME}) LIKE @inner OR LOWER(v.canonical_name) LIKE @like) AND (@only::text IS NULL OR @only = 'vendor') GROUP BY v.id
      UNION ALL SELECT 'company', c.id, c.name, ${slugOf("company", "c")}, c.website, COUNT(DISTINCT e.vendor_id)::int, NULL FROM companies c JOIN stack_edges e ON e.company_id = c.id
        WHERE (LOWER(c.name) LIKE @like OR LOWER(c.name) LIKE @inner) AND (@only::text IS NULL OR @only = 'company') GROUP BY c.id) hits) ranked
    WHERE position <= @read
    ORDER BY (LOWER(name) = @term) DESC, count DESC, name`, { like, inner: `% ${like}`, term, only, read: most * 5 });
  const shown = { vendor: 0, company: 0 };
  // A name typed in full is always found.
  return hits.filter((hit) => (hit.type === "company" || hit.name.toLowerCase() === term || !skip(hit)) && ++shown[hit.type] <= most);
}

export async function getCoverage() {
  // "Tools" are categorised vendors, as on the homepage and in every list; uncategorised names are counted apart.
  const totals = await queryOne<{ companies: number; indexed: number; vendors: number; uncategorised: number; edges: number; latest: Date | null }>(`
    SELECT COUNT(DISTINCT e.company_id)::int AS companies, (SELECT COUNT(*)::int FROM companies) AS indexed,
      COUNT(DISTINCT e.vendor_id) FILTER (WHERE v.stack_category IS NOT NULL)::int AS vendors,
      COUNT(DISTINCT e.vendor_id) FILTER (WHERE v.stack_category IS NULL)::int AS uncategorised,
      COUNT(DISTINCT (e.company_id, e.vendor_id))::int AS edges, MAX(e.last_seen_at) AS latest FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id`);
  const [kinds, held, sources] = await Promise.all([
    query<{ kind: EvidenceKind; edges: number }>("SELECT kind, COUNT(DISTINCT (company_id, vendor_id))::int AS edges FROM stack_edges GROUP BY 1 ORDER BY 2 DESC"),
    query<{ resolution: string; n: number }>("SELECT resolution, COUNT(*)::int AS n FROM stack_customer_evidence WHERE company_id IS NULL GROUP BY 1 ORDER BY 2 DESC"),
    query<{ title: string; url: string; companies: number }>(`SELECT ls.title, ls.url, COUNT(lm.company_id)::int AS companies FROM company_list_sources ls JOIN company_list_memberships lm ON lm.source_url = ls.url
      WHERE ls.url LIKE 'http%' AND ls.title IS NOT NULL GROUP BY 1, 2 ORDER BY 3 DESC`),
  ]);
  return { totals: totals!, kinds, held, sources, crawled: PROVIDERS.filter((provider) => provider.customersUrl).length };
}

const inList = (prefix: string, values: number[]) => ({
  sql: values.map((_, i) => `@${prefix}${i}`).join(", "),
  params: Object.fromEntries(values.map((value, i) => [`${prefix}${i}`, value])),
});

/** Companies with at least one tool: the "of N companies tracked" in page text. */
export async function countStackCompanies() {
  return (await queryOne<{ n: number }>("SELECT COUNT(DISTINCT company_id)::int AS n FROM stack_edges"))?.n ?? 0;
}

export type Reach = { id: number; companies: number; rank: number; of: number };
const REACH = `SELECT id, companies, RANK() OVER (PARTITION BY category ORDER BY companies DESC)::int AS rank, COUNT(*) OVER (PARTITION BY category)::int AS "of"
  FROM (SELECT v.id::int AS id, v.stack_category AS category, COUNT(DISTINCT e.company_id)::int AS companies
        FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id GROUP BY v.id) counts`;

/** For each vendor: companies using it, and its rank among vendors of its category. One scan of every vendor, so a cache can hold it for all pages. */
export async function getAllReach() {
  return query<Reach>(REACH);
}

/** Other companies using any of these vendors, most overlap first. */
export async function getCompaniesUsing(vendorIds: number[], exceptCompany: number, limit: number) {
  if (!vendorIds.length) return [];
  const ids = inList("v", vendorIds);
  return query<CompanyRef & { shared: number }>(`
    SELECT c.id, c.name, ${C_SLUG}, c.website, COUNT(DISTINCT e.vendor_id)::int AS shared FROM stack_edges e JOIN companies c ON c.id = e.company_id
    WHERE e.vendor_id IN (${ids.sql}) AND e.company_id <> @except GROUP BY c.id ORDER BY shared DESC, ${PROMINENCE} DESC, c.name LIMIT @limit`,
  { ...ids.params, except: exceptCompany, limit });
}

/** Every page worth listing in the sitemap, read fresh so new links appear without a deploy. */
export async function getSitemapRows() {
  const [companies, vendors, categories] = await Promise.all([
    query<{ id: number; name: string; slug: string | null; updated: Date; categories: string[] | null }>(`
      SELECT c.id, c.name, ${C_SLUG}, MAX(e.last_seen_at) AS updated, ARRAY_AGG(DISTINCT v.stack_category) FILTER (WHERE v.stack_category IS NOT NULL) AS categories
      FROM stack_edges e JOIN companies c ON c.id = e.company_id JOIN vendors v ON v.id = e.vendor_id GROUP BY c.id ORDER BY c.id`),
    query<{ id: number; name: string; slug: string | null; category: string | null; updated: Date }>(`SELECT v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.stack_category AS category, MAX(e.last_seen_at) AS updated
      FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id GROUP BY v.id ORDER BY v.id`),
    query<{ id: string; updated: Date }>(`SELECT v.stack_category AS id, MAX(e.last_seen_at) AS updated FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id
      WHERE v.stack_category IS NOT NULL GROUP BY 1 ORDER BY 1`),
  ]);
  return { companies: companies.map((row) => ({ ...row, categories: row.categories ?? [] })), vendors, categories };
}

/**
 * Which entity an address names, and the address it should be served at.
 * A current slug is served as is. A retired slug, an id-based address
 * ("cognition-x638"), a merged vendor's address or a merged company's address answers with `redirect`.
 */
export async function resolveAddress(kind: "company" | "vendor", token: string, idFromToken: (token: string) => number | null) {
  const byslug = await queryOne<{ entity_id: number; current: boolean }>("SELECT entity_id::int AS entity_id, current FROM stack_slugs WHERE kind = @kind AND slug = @token", { kind, token });
  let id = byslug?.entity_id ?? idFromToken(token);
  if (id === null || (kind === "vendor" && id <= 0)) return null;
  if (kind === "vendor") id = Number((await queryOne<{ id: string }>("SELECT COALESCE(stack_merged_into, id) AS id FROM vendors WHERE id = @id", { id }))?.id ?? id);
  // A renamed, bought or twice-indexed company answers as the company it now counts as.
  else id = (await queryOne<{ id: number }>("SELECT target_id AS id FROM stack_company_links WHERE company_id = @id AND target_id IS NOT NULL", { id }))?.id ?? id;
  const slug = (await queryOne<{ slug: string }>("SELECT slug FROM stack_slugs WHERE kind = @kind AND entity_id = @id AND current", { kind, id }))?.slug ?? null;
  return { id, redirect: slug && slug !== token ? slug : null };
}

/** How many tools each category holds, for the category menu. */
export async function getCategoryCounts() {
  const rows = await query<{ id: string; n: number }>(`SELECT v.stack_category AS id, COUNT(DISTINCT v.id)::int AS n FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id
    WHERE v.stack_category IS NOT NULL GROUP BY 1`);
  return new Map(rows.map((row) => [row.id, row.n]));
}

export type CompanyTag = { id: string; label: string; kind: "sector" | "list"; companies: number };
/** What the companies using one vendor are: their sectors and the lists they appear on, to filter that vendor's page. */
export async function getCompanyTags(vendorId: number) {
  const rows = await query<{ id: number; tag: string }>(`
    WITH users AS (SELECT DISTINCT company_id AS id FROM stack_edges WHERE vendor_id = @vendorId)
    SELECT u.id, 'sector:' || cs.sector AS tag FROM users u JOIN stack_company_sectors cs ON cs.company_id = u.id
    UNION SELECT u.id, ls.publisher FROM users u JOIN company_list_memberships lm ON lm.company_id = u.id JOIN company_list_sources ls ON ls.url = lm.source_url
    UNION SELECT u.id, 'yc' FROM users u JOIN companies c ON c.id = u.id WHERE c.source_kind = 'yc'
    ORDER BY 1, 2`, { vendorId });
  const label = (tag: string) => (tag.startsWith("sector:") ? sectorLabel(tag.slice(7)) : tag === "yc" ? "Y Combinator" : COHORT_LABEL[tag]) ?? null;
  const byCompany = new Map<number, string[]>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!label(row.tag)) continue;
    byCompany.set(row.id, [...(byCompany.get(row.id) ?? []), row.tag]);
    counts.set(row.tag, (counts.get(row.tag) ?? 0) + 1);
  }
  const tags = [...counts].map(([id, companies]): CompanyTag => ({ id, label: label(id)!, kind: id.startsWith("sector:") ? "sector" : "list", companies }))
    .sort((a, b) => b.companies - a.companies || a.label.localeCompare(b.label));
  return { tags, byCompany };
}

// A sourced founding year, else a free estimate, else the YC batch year (flagged, since it trails founding).
export const FOUNDING_YEAR = "COALESCE(c.founded_year, c.founded_year_estimate, substring(c.batch from '(?:19|20)[0-9]{2}')::int)";
const BATCH_DATED = "(c.founded_year IS NULL AND c.founded_year_estimate IS NULL)";

/** The category's vendors by the founding year of the companies using them, colored in `ranked` order. */
export async function getFoundingYears(cohort: string, category: string, ranked: { id: number; name: string }[]) {
  const params = { cohort, category };
  const [rows, companyRows] = await Promise.all([
    query<YearRow>(`
      SELECT e.vendor_id::int AS vendor_id, ${V_NAME} AS name, ${FOUNDING_YEAR} AS year, ${BATCH_DATED} AS batch_dated, COUNT(DISTINCT c.id)::int AS companies
      FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id
      WHERE v.stack_category = @category AND ${FOUNDING_YEAR} IS NOT NULL AND ${COHORT_FILTER}
      GROUP BY 1, 2, 3, 4`, params),
    query<{ year: number; batch_dated: boolean; companies: number }>(`
      SELECT ${FOUNDING_YEAR} AS year, ${BATCH_DATED} AS batch_dated, COUNT(DISTINCT c.id)::int AS companies
      FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id
      WHERE v.stack_category = @category AND ${FOUNDING_YEAR} IS NOT NULL AND ${COHORT_FILTER}
      GROUP BY 1, 2`, params),
  ]);
  return buildFoundingChart(ranked, rows, companyRows);
}

export type HistoryYear = { year: number; companies: number; listing: number };
/** A year needs at least this many companies with a known list to be shown. */
export const HISTORY_MIN_COMPANIES = 10;

/**
 * Of the companies whose archived subprocessor list is known at the end of each year, how many name the vendor.
 * A list holds until the company's next reliable copy, and only while its page was still being archived that year.
 * Null where the history tables do not exist yet (a database no history was loaded into).
 */
export async function getVendorHistory(vendorId: number): Promise<HistoryYear[] | null> {
  try {
    const rows = await query<HistoryYear>(`
      WITH snaps AS (
        SELECT s.id, COALESCE(l.target_id, s.company_id) AS company_id, s.captured_at, s.reliable
        FROM stack_history_snapshots s LEFT JOIN stack_company_links l ON l.company_id = s.company_id),
      spans AS (SELECT company_id, MAX(captured_at) AS last_at FROM snaps GROUP BY 1),
      years AS (SELECT generate_series(2020, EXTRACT(YEAR FROM NOW())::int) AS year),
      held AS (
        SELECT DISTINCT ON (y.year, s.company_id) y.year, s.company_id, s.id
        FROM years y JOIN snaps s ON s.reliable AND s.captured_at < make_date(y.year + 1, 1, 1)
        JOIN spans p ON p.company_id = s.company_id AND p.last_at >= make_date(y.year, 1, 1)
        ORDER BY y.year, s.company_id, s.captured_at DESC)
      SELECT h.year::int AS year, COUNT(*)::int AS companies,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM stack_history_vendors hv JOIN vendors v ON v.id = hv.vendor_id
          WHERE hv.snapshot_id = h.id AND COALESCE(v.stack_merged_into, v.id) = @vendor))::int AS listing
      FROM held h GROUP BY h.year ORDER BY h.year`, { vendor: vendorId });
    return rows.filter((row) => row.companies >= HISTORY_MIN_COMPANIES);
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") return null; // undefined_table
    throw error;
  }
}

const CATEGORISED = `stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id WHERE v.stack_category IS NOT NULL`;

/** Each tool's companies among the recently founded and among the long established: the landing page's generation gap. */
export async function getGenerations(now = new Date()): Promise<Generations> {
  const years = generationYears(now);
  const era = `CASE WHEN ${FOUNDING_YEAR} >= @youngFrom THEN 'young' WHEN ${FOUNDING_YEAR} <= @oldUntil THEN 'old' END`;
  const [totals, vendors] = await Promise.all([
    queryOne<{ young: number; old: number; dated: number }>(`
      SELECT COUNT(*) FILTER (WHERE era = 'young')::int AS young, COUNT(*) FILTER (WHERE era = 'old')::int AS old, COUNT(*)::int AS dated
      FROM (SELECT DISTINCT c.id, ${era} AS era FROM ${CATEGORISED} AND ${FOUNDING_YEAR} IS NOT NULL) companies`, years),
    query<GapVendor>(`
      SELECT v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain,
        COUNT(DISTINCT c.id) FILTER (WHERE ${era} = 'young')::int AS young, COUNT(DISTINCT c.id) FILTER (WHERE ${era} = 'old')::int AS old
      FROM ${CATEGORISED} AND ${FOUNDING_YEAR} IS NOT NULL
      GROUP BY v.id HAVING COUNT(DISTINCT c.id) FILTER (WHERE ${era} IS NOT NULL) >= @min`, { ...years, min: GAP_MIN_COMPANIES }),
  ]);
  return { ...years, young: totals?.young ?? 0, old: totals?.old ?? 0, dated: totals?.dated ?? 0, vendors };
}

export type FeedCompany = CompanyRef & { vendors: number; year: number | null; added: Date | string; tools: { name: string; domain: string }[] };
const FEED_TOOLS = 7;
const FEED_COLUMNS = `c.id, c.name, ${C_SLUG}, c.website, ${FOUNDING_YEAR} AS year, COUNT(DISTINCT e.vendor_id)::int AS vendors, MIN(e.first_seen_at) AS added`;

/** Adds each company's most widely used tools, for the row of logos beside it. */
async function withTools(rows: Omit<FeedCompany, "tools">[]): Promise<FeedCompany[]> {
  if (!rows.length) return [];
  const ids = inList("c", rows.map((row) => Number(row.id)));
  const tools = await query<{ company_id: number; name: string; domain: string }>(`
    SELECT company_id, name, domain FROM (
      SELECT e.company_id, ${V_NAME} AS name, v.domain, ROW_NUMBER() OVER (PARTITION BY e.company_id ORDER BY p.n DESC, v.id) AS place
      FROM (SELECT DISTINCT company_id, vendor_id FROM stack_edges WHERE company_id IN (${ids.sql})) e
      JOIN vendors v ON v.id = e.vendor_id
      JOIN (SELECT vendor_id, COUNT(DISTINCT company_id) AS n FROM stack_edges GROUP BY 1) p ON p.vendor_id = e.vendor_id
      WHERE v.stack_category IS NOT NULL AND v.domain IS NOT NULL) ranked
    WHERE place <= @per ORDER BY company_id, place`, { ...ids.params, per: FEED_TOOLS });
  return rows.map((row) => ({ ...row, tools: tools.filter((tool) => Number(tool.company_id) === Number(row.id)).map(({ name, domain }) => ({ name, domain })) }));
}

/** Companies founded in the last four calendar years with the most tools on record. */
export async function getYoungDocumented(limit: number, now = new Date()) {
  return withTools(await query<Omit<FeedCompany, "tools">>(`SELECT ${FEED_COLUMNS} FROM ${CATEGORISED} AND ${FOUNDING_YEAR} >= @since
    GROUP BY c.id ORDER BY vendors DESC, c.name LIMIT @limit`, { since: now.getUTCFullYear() - 3, limit }));
}

/** Companies whose first evidence arrived in the last `days` days, with enough tools to be worth opening. */
export async function getRecentlyAdded(limit: number, days = 14, minTools = 5) {
  return withTools(await query<Omit<FeedCompany, "tools">>(`SELECT ${FEED_COLUMNS} FROM ${CATEGORISED}
    GROUP BY c.id HAVING MIN(e.first_seen_at) > NOW() - make_interval(days => @days) AND COUNT(DISTINCT e.vendor_id) >= @minTools
    ORDER BY vendors DESC, c.name LIMIT @limit`, { limit, days, minTools }));
}

/** A company can show a pairing only if two or more of its tools are known. */
const MULTI_TOOL = "SELECT company_id FROM stack_edges GROUP BY company_id HAVING COUNT(DISTINCT vendor_id) >= 2";

/** Among companies with two or more known tools: how many there are, and how many use each categorised vendor. One scan, so a cache can hold it for every tool page. */
export async function getPairingBase() {
  const rows = await query<{ id: number | null; companies: number }>(`
    WITH multi AS (${MULTI_TOOL})
    SELECT NULL::int AS id, COUNT(*)::int AS companies FROM multi
    UNION ALL SELECT v.id::int, COUNT(DISTINCT e.company_id)::int FROM stack_edges e JOIN multi m ON m.company_id = e.company_id JOIN vendors v ON v.id = e.vendor_id
    WHERE v.stack_category IS NOT NULL GROUP BY v.id`);
  return { companies: rows.find((row) => row.id === null)?.companies ?? 0, totals: rows.flatMap((row) => row.id === null ? [] : [[row.id, row.companies] as [number, number]]) };
}

/** A vendor's customers that have another known tool, and every categorised tool enough of them share. */
export async function getPairing(vendorId: number) {
  const [customers, paired] = await Promise.all([
    queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM (SELECT DISTINCT company_id FROM stack_edges WHERE vendor_id = @vendorId) a
      WHERE EXISTS (SELECT 1 FROM stack_edges b WHERE b.company_id = a.company_id AND b.vendor_id <> @vendorId)`, { vendorId }),
    query<PairedVendor>(`
      SELECT v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, COUNT(DISTINCT b.company_id)::int AS shared
      FROM (SELECT DISTINCT company_id FROM stack_edges WHERE vendor_id = @vendorId) a JOIN stack_edges b ON b.company_id = a.company_id AND b.vendor_id <> @vendorId
      JOIN vendors v ON v.id = b.vendor_id WHERE v.stack_category IS NOT NULL GROUP BY v.id HAVING COUNT(DISTINCT b.company_id) >= @min`, { vendorId, min: PAIR_MIN_SHARED }),
  ]);
  return { customers: customers?.n ?? 0, paired };
}

export type OverlapTool = { id: number; name: string; slug: string | null; domain: string | null };
export type OverlapCompany = CompanyRef & { shared: number; total: number; tools: OverlapTool[] };

/**
 * The companies whose categorised tools overlap most with this company's, each with the tools in common, least widely used first.
 * Null when the company has too few tools for an overlap to mean anything, or nothing comes close.
 */
export function getStackOverlap(companyId: number, limit = 8) {
  return overlapWith({ sql: "SELECT vendor_id FROM stack_edges WHERE company_id = @companyId", params: { companyId } }, companyId, limit);
}

/** The same for a list of tools someone typed in, which can be shorter than a researched stack. */
export function getToolsOverlap(vendorIds: number[], limit = 8) {
  return overlapWith({ sql: "SELECT UNNEST(string_to_array(@own, ',')::bigint[])", params: { own: vendorIds.join(",") } }, 0, limit, { minTools: TYPED_MIN_TOOLS, minShared: TYPED_MIN_SHARED, minTotal: TYPED_MIN_TOTAL });
}

async function overlapWith(own: { sql: string; params: NonNullable<Params> }, except: number, limit: number, least = { minTools: OVERLAP_MIN_TOOLS, minShared: OVERLAP_MIN_SHARED, minTotal: 0 }): Promise<{ tools: number; companies: OverlapCompany[] } | null> {
  // A tool's weight is the log of how rare it is: one used by every company adds nothing, one used by ten adds a lot.
  const rows = await query<{ id: string | null; shared: number; total: number; shared_weight: number; total_weight: number }>(`
    WITH pairs AS MATERIALIZED (SELECT DISTINCT e.company_id, e.vendor_id FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id WHERE v.stack_category IS NOT NULL),
      weight AS MATERIALIZED (SELECT vendor_id, LN((SELECT COUNT(DISTINCT company_id) FROM pairs)::float / COUNT(*)) AS w FROM pairs GROUP BY 1),
      weighted AS MATERIALIZED (SELECT p.company_id, p.vendor_id, w.w FROM pairs p JOIN weight w USING (vendor_id)),
      own AS MATERIALIZED (SELECT vendor_id, w FROM weight WHERE vendor_id IN (${own.sql})),
      cand AS MATERIALIZED (SELECT p.company_id, COUNT(*)::int AS shared, SUM(o.w)::float AS shared_weight FROM weighted p JOIN own o USING (vendor_id)
        WHERE p.company_id <> @except GROUP BY 1 HAVING COUNT(*) >= @minShared)
    SELECT NULL::bigint AS id, 0 AS shared, COUNT(*)::int AS total, 0::float AS shared_weight, COALESCE(SUM(w), 0)::float AS total_weight FROM own
    UNION ALL SELECT cand.company_id, cand.shared, COUNT(*)::int, cand.shared_weight, SUM(p.w)::float FROM weighted p JOIN cand USING (company_id) GROUP BY cand.company_id, cand.shared, cand.shared_weight`,
  { ...own.params, except, minShared: least.minShared });
  const mine = rows.find((row) => row.id === null);
  if (!mine || mine.total < least.minTools) return null;
  const candidates = rows.flatMap((row): OverlapCandidate[] => row.id === null ? [] : [{ id: Number(row.id), shared: row.shared, total: row.total, sharedWeight: row.shared_weight, totalWeight: row.total_weight }]);
  const ranked = rankOverlap(candidates, { tools: mine.total, weight: mine.total_weight }, limit, least);
  if (!ranked.length) return null;
  const ids = inList("c", ranked.map((row) => row.id));
  const [companies, tools] = await Promise.all([
    getCompanies(ranked.map((row) => row.id)),
    query<OverlapTool & { company_id: string }>(`
      SELECT DISTINCT b.company_id, v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, used.companies
      FROM stack_edges b JOIN vendors v ON v.id = b.vendor_id
      JOIN (SELECT vendor_id, COUNT(DISTINCT company_id)::int AS companies FROM stack_edges WHERE vendor_id IN (${own.sql}) GROUP BY 1) used ON used.vendor_id = v.id
      WHERE b.company_id IN (${ids.sql}) AND v.stack_category IS NOT NULL ORDER BY used.companies, name`, { ...ids.params, ...own.params }),
  ]);
  return { tools: mine.total, companies: ranked.flatMap((row): OverlapCompany[] => {
    const company = companies.find((item) => item.id === row.id);
    return company ? [{ ...company, shared: row.shared, total: row.total,
      tools: tools.filter((tool) => Number(tool.company_id) === row.id).map(({ id, name, slug, domain }) => ({ id, name, slug, domain })) }] : [];
  }) };
}
