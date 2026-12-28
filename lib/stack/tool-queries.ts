import { alternativesTo } from "./also";
import { HOST_OF, sameBusinessDomains } from "./domains";
import { STRENGTH_SQL, type Strength } from "./freshness";
import type { EvidenceKind } from "./evidence-kinds";
import type { Group } from "./finder";
import { STACK_CATEGORIES, type StackCategory } from "./providers";
import { C_SLUG, FOUNDING_YEAR, PROMINENCE, V_NAME, V_SLUG, categoryById, getCompanies, groupEvidence, query, queryOne, searchGraph, type CompanyRef, type SearchHit, type SearchLink } from "./queries";
import { closest, junkNames, matchTool, namesCategory, parseQuery, squash, typosAllowed, type CatalogTool } from "./search-intent";
import { sectorLabel } from "./sectors";
import { findSwitches, type ListChange, type ListCopy, type ListedTool } from "./switches";
import { keptRates } from "./kept";
import { buildToolMap, findRivals, type ListedStack, type Rivals, type ToolMap } from "./tool-map";
import { generationYears } from "./explore";

// Queries behind the pages that answer a question: compare tools, shortlist, find companies, my stack, list changes, search.

export type Tool = { id: number; name: string; slug: string | null; domain: string | null; category: StackCategory | null; /** Categories it belongs to besides its main one. */ also?: StackCategory[] };
const idList = (ids: number[]) => ids.join(",");
const ANY_ID = (param: string) => `ANY(string_to_array(@${param}, ',')::bigint[])`;

/** The tools a list of page addresses names, in order, each once. Retired addresses and merged vendors lead to the current tool. */
export async function getToolsByToken(tokens: string[], idFromToken: (token: string) => number | null): Promise<Tool[]> {
  if (!tokens.length) return [];
  const params = Object.fromEntries(tokens.map((token, index) => [`t${index}`, token]));
  const slugs = await query<{ slug: string; id: number }>(`SELECT slug, entity_id::int AS id FROM stack_slugs WHERE kind = 'vendor' AND slug IN (${tokens.map((_, index) => `@t${index}`).join(", ")})`, params);
  const bySlug = new Map(slugs.map((row) => [row.slug, row.id]));
  const wanted = tokens.map((token) => bySlug.get(token) ?? idFromToken(token)).filter((id): id is number => id !== null && id > 0);
  if (!wanted.length) return [];
  const rows = await query<Tool & { asked: number }>(`SELECT asked.id::int AS asked, v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, v.stack_also AS also
    FROM vendors asked JOIN vendors v ON v.id = COALESCE(asked.stack_merged_into, asked.id) WHERE asked.id = ${ANY_ID("ids")}`, { ids: idList(wanted) });
  const seen = new Set<number>();
  return wanted.flatMap((id) => {
    const row = rows.find((item) => item.asked === id);
    return row && !seen.has(row.id) && seen.add(row.id) ? [{ id: row.id, name: row.name, slug: row.slug, domain: row.domain, category: row.category, also: row.also }] : [];
  });
}

const GROUP_FILTER = `(@sector = '' OR EXISTS (SELECT 1 FROM stack_company_sectors cs WHERE cs.company_id = c.id AND cs.sector = substr(@sector, 8)))
  AND (@list = '' OR (@list = 'yc' AND c.source_kind = 'yc') OR EXISTS (SELECT 1 FROM company_list_memberships lm JOIN company_list_sources ls ON ls.url = lm.source_url WHERE lm.company_id = c.id AND ls.publisher = @list))
  AND (@from::int IS NULL OR ${FOUNDING_YEAR} >= @from::int) AND (@to::int IS NULL OR ${FOUNDING_YEAR} <= @to::int)`;

export type ShortlistRow = Tool & { companies: number; strong: number; examples: CompanyRef[] };
/** The tools of one category that a group of companies uses, most used first, out of the group's companies known to use any of them. */
export async function getShortlist(category: string, group: Group, examples = 6): Promise<{ companies: number; tools: ShortlistRow[] }> {
  const rows = await query<{ vendor_id: number | null; name: string | null; slug: string | null; domain: string | null; companies: number; strong: number; examples: CompanyRef[] | null }>(`
    WITH pairs AS (SELECT e.vendor_id, e.company_id, ${STRENGTH_SQL} AS strength FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id
        WHERE v.stack_category = @category AND ${GROUP_FILTER} GROUP BY 1, 2),
      ranked AS (SELECT p.*, c.name, ${C_SLUG}, c.website, ROW_NUMBER() OVER (PARTITION BY p.vendor_id ORDER BY (p.strength <> 'light') DESC, ${PROMINENCE} DESC, c.name, c.id) AS place FROM pairs p JOIN companies c ON c.id = p.company_id)
    SELECT NULL::int AS vendor_id, NULL AS name, NULL AS slug, NULL AS domain, COUNT(DISTINCT company_id)::int AS companies, 0 AS strong, NULL::json AS examples FROM pairs
    UNION ALL SELECT v.id::int, ${V_NAME}, ${V_SLUG}, v.domain, COUNT(*)::int, COUNT(*) FILTER (WHERE r.strength = 'strong')::int,
      JSON_AGG(JSON_BUILD_OBJECT('id', r.company_id, 'name', r.name, 'slug', r.slug, 'website', r.website) ORDER BY r.place) FILTER (WHERE r.place <= @examples)
    FROM ranked r JOIN vendors v ON v.id = r.vendor_id GROUP BY v.id`, { category, ...group, examples });
  return {
    companies: rows.find((row) => row.vendor_id === null)?.companies ?? 0,
    tools: rows.flatMap((row): ShortlistRow[] => row.vendor_id === null ? [] : [{ id: row.vendor_id, name: row.name!, slug: row.slug, domain: row.domain, category: category as StackCategory, companies: row.companies, strong: row.strong, examples: row.examples ?? [] }])
      .sort((a, b) => b.companies - a.companies || a.name.localeCompare(b.name)),
  };
}

export type StackSlot = { category: StackCategory; /** Companies in the group with a known tool for this job: what every share is out of. */ companies: number; /** Every tool the group is known to use for it; `tools` holds the leading ones. */ known: number; tools: (Tool & { companies: number })[] };
/** The tools a group of companies uses for each of several jobs, most used first. */
export async function getUsualStack(categories: StackCategory[], group: Group, limit = 40): Promise<StackSlot[]> {
  const rows = await query<{ category: StackCategory; total: number; known: number; id: number; name: string; slug: string | null; domain: string | null; companies: number }>(`
    WITH pairs AS (SELECT DISTINCT v.stack_category AS category, v.id AS vendor_id, c.id AS company_id FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id
        WHERE v.stack_category = ANY(string_to_array(@categories, ',')) AND ${GROUP_FILTER}),
      totals AS (SELECT category, COUNT(DISTINCT company_id)::int AS total, COUNT(DISTINCT vendor_id)::int AS known FROM pairs GROUP BY 1),
      ranked AS (SELECT category, vendor_id, COUNT(*)::int AS companies, ROW_NUMBER() OVER (PARTITION BY category ORDER BY COUNT(*) DESC, vendor_id) AS place FROM pairs GROUP BY 1, 2)
    SELECT r.category, t.total, t.known, v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, r.companies FROM ranked r JOIN totals t USING (category) JOIN vendors v ON v.id = r.vendor_id WHERE r.place <= @limit ORDER BY r.place`,
  { categories: categories.join(","), ...group, limit });
  return categories.flatMap((category) => {
    const mine = rows.filter((row) => row.category === category);
    return mine.length ? [{ category, companies: mine[0].total, known: mine[0].known, tools: mine.map(({ id, name, slug, domain, companies }) => ({ id, name, slug, domain, category, companies })) }] : [];
  });
}

export type SharedTool = Tool & { /** Other companies known to use it. */ others: number; examples: CompanyRef[] };
/** A company's own tools with the best-known others that use them. The rarest come first, once a handful of companies share them: everyone uses analytics. */
export async function getSharedTools(companyId: number, limit = 3, examples = 5): Promise<SharedTool[]> {
  return query<SharedTool>(`
    WITH pairs AS (SELECT DISTINCT o.vendor_id, o.company_id FROM stack_edges mine JOIN stack_edges o ON o.vendor_id = mine.vendor_id WHERE mine.company_id = @companyId AND o.company_id <> @companyId),
      chosen AS (SELECT vendor_id, COUNT(*)::int AS others FROM pairs GROUP BY 1 ORDER BY COUNT(*) >= @examples::int DESC, 2, 1 LIMIT @limit),
      ranked AS (SELECT p.vendor_id, c.id, c.name, ${C_SLUG}, c.website, ROW_NUMBER() OVER (PARTITION BY p.vendor_id ORDER BY ${PROMINENCE} DESC, c.name, c.id) AS place
        FROM pairs p JOIN chosen USING (vendor_id) JOIN companies c ON c.id = p.company_id)
    SELECT v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, chosen.others,
      (SELECT JSON_AGG(JSON_BUILD_OBJECT('id', r.id, 'name', r.name, 'slug', r.slug, 'website', r.website) ORDER BY r.place) FROM ranked r WHERE r.vendor_id = v.id AND r.place <= @examples) AS examples
    FROM chosen JOIN vendors v ON v.id = chosen.vendor_id ORDER BY chosen.others >= @examples::int DESC, chosen.others, v.id`, { companyId, limit, examples });
}

/** How much is on record for a group: companies with any tool, the categorised tools they use, and company-tool links. */
export async function getGroupTotals(group: Group) {
  const [totals] = await query<{ companies: number; tools: number; links: number }>(`SELECT COUNT(DISTINCT c.id)::int AS companies, COUNT(DISTINCT v.id) FILTER (WHERE v.stack_category IS NOT NULL)::int AS tools, COUNT(DISTINCT (c.id, v.id))::int AS links
    FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id WHERE ${GROUP_FILTER}`, { ...group });
  return totals;
}

export type FoundEvidence = { vendorId: number; kind: EvidenceKind; url: string | null; text: string | null; seenAt: string };
export type FoundCompany = CompanyRef & { one_liner: string | null; year: number | null; evidence: FoundEvidence[] };
/** Companies with evidence of every tool in `uses`, none known to use one in `lacks`, best known first. */
export async function findCompanies(uses: number[], lacks: number[], group: Group, offset: number, limit: number): Promise<{ total: number; companies: FoundCompany[] }> {
  if (!uses.length) return { total: 0, companies: [] };
  const params = { uses: idList(uses), needed: uses.length, lacks: idList(lacks), ...group };
  const matches = `companies c JOIN (SELECT company_id FROM stack_edges WHERE vendor_id = ${ANY_ID("uses")} GROUP BY 1 HAVING COUNT(DISTINCT vendor_id) = @needed) u ON u.company_id = c.id
    WHERE NOT EXISTS (SELECT 1 FROM (SELECT DISTINCT company_id FROM stack_edges WHERE vendor_id = ${ANY_ID("lacks")}) x WHERE x.company_id = c.id) AND ${GROUP_FILTER}`;
  const [count, rows] = await Promise.all([
    queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${matches}`, params),
    query<Omit<FoundCompany, "evidence">>(`SELECT c.id, c.name, ${C_SLUG}, c.website, c.one_liner, ${FOUNDING_YEAR} AS year FROM ${matches}
      ORDER BY ${PROMINENCE} DESC, c.name, c.id LIMIT @limit OFFSET @offset`, { ...params, limit, offset }),
  ]);
  const evidence = rows.length ? await query<{ id: number; vendor_id: number; kind: EvidenceKind; confidence: string; evidence_url: string | null; evidence_text: string | null; last_seen_at: Date }>(`
    SELECT company_id::int AS id, vendor_id::int AS vendor_id, kind, confidence, evidence_url, evidence_text, last_seen_at FROM stack_edges
    WHERE company_id = ${ANY_ID("companies")} AND vendor_id = ${ANY_ID("uses")} ORDER BY confidence DESC, last_seen_at DESC`, { companies: idList(rows.map((row) => row.id)), uses: params.uses }) : [];
  const byCompany = new Map<number, FoundEvidence[]>();
  for (const vendorId of uses) for (const item of groupEvidence(evidence.filter((row) => row.vendor_id === vendorId)))
    byCompany.set(item.id, [...(byCompany.get(item.id) ?? []), ...item.evidence.map(({ kind, url, text, seenAt }) => ({ vendorId, kind, url, text, seenAt }))]);
  return { total: count?.n ?? 0, companies: rows.map((row) => ({ ...row, evidence: byCompany.get(row.id) ?? [] })) };
}

export type ToolProfile = {
  id: number; companies: number; latest: string | null; strength: Record<Strength, number>;
  dated: number; young: number; old: number; sectors: { id: string; label: string; companies: number }[]; examples: CompanyRef[];
};
export type ToolComparison = { youngFrom: number; oldUntil: number; profiles: ToolProfile[]; pairs: { a: number; b: number; companies: number; examples: CompanyRef[] }[] };
/** Who uses each of a few tools, side by side, and who uses more than one of them. */
export async function getToolComparison(ids: number[], now = new Date()): Promise<ToolComparison> {
  const years = generationYears(now), params = { ids: idList(ids) };
  const PAIRS = `pairs AS MATERIALIZED (SELECT e.vendor_id, e.company_id, ${STRENGTH_SQL} AS strength, MAX(e.last_seen_at) AS seen FROM stack_edges e WHERE e.vendor_id = ${ANY_ID("ids")} GROUP BY 1, 2)`;
  const ref = "JSON_BUILD_OBJECT('id', id, 'name', name, 'slug', slug, 'website', website)";
  const [totals, sectors, examples, shared] = await Promise.all([
    query<{ id: number; companies: number; latest: Date; strong: number; good: number; light: number; dated: number; young: number; old: number }>(`WITH ${PAIRS}
      SELECT p.vendor_id::int AS id, COUNT(*)::int AS companies, MAX(p.seen) AS latest, COUNT(*) FILTER (WHERE strength = 'strong')::int AS strong, COUNT(*) FILTER (WHERE strength = 'good')::int AS good, COUNT(*) FILTER (WHERE strength = 'light')::int AS light,
        COUNT(${FOUNDING_YEAR})::int AS dated, COUNT(*) FILTER (WHERE ${FOUNDING_YEAR} >= @youngFrom::int)::int AS young, COUNT(*) FILTER (WHERE ${FOUNDING_YEAR} <= @oldUntil::int)::int AS old
      FROM pairs p JOIN companies c ON c.id = p.company_id GROUP BY 1`, { ...params, ...years }),
    query<{ id: number; sector: string; companies: number }>(`WITH ${PAIRS} SELECT p.vendor_id::int AS id, cs.sector, COUNT(*)::int AS companies FROM pairs p JOIN stack_company_sectors cs ON cs.company_id = p.company_id
      WHERE cs.sector NOT LIKE 'tool:%' GROUP BY 1, 2 ORDER BY 3 DESC, 2`, params),
    // Companies using only this one of the compared tools say most about who picks it.
    query<{ vendor_id: number; list: CompanyRef[] }>(`WITH ${PAIRS} SELECT vendor_id::int AS vendor_id, JSON_AGG(${ref} ORDER BY place) AS list FROM (
        SELECT p.vendor_id, c.id, c.name, ${C_SLUG}, c.website, ROW_NUMBER() OVER (PARTITION BY p.vendor_id ORDER BY (p.strength <> 'light') DESC, ${PROMINENCE} DESC, c.name, c.id) AS place
        FROM pairs p JOIN companies c ON c.id = p.company_id WHERE NOT EXISTS (SELECT 1 FROM pairs o WHERE o.company_id = p.company_id AND o.vendor_id <> p.vendor_id)) x WHERE place <= 8 GROUP BY 1`, params),
    query<{ a: number; b: number; companies: number; list: CompanyRef[] }>(`WITH ${PAIRS} SELECT a::int AS a, b::int AS b, COUNT(*)::int AS companies, JSON_AGG(${ref} ORDER BY place) FILTER (WHERE place <= 8) AS list FROM (
        SELECT x.vendor_id AS a, y.vendor_id AS b, c.id, c.name, ${C_SLUG}, c.website, ROW_NUMBER() OVER (PARTITION BY x.vendor_id, y.vendor_id ORDER BY ${PROMINENCE} DESC, c.name, c.id) AS place
        FROM pairs x JOIN pairs y ON y.company_id = x.company_id AND y.vendor_id > x.vendor_id JOIN companies c ON c.id = x.company_id) z GROUP BY 1, 2 ORDER BY 3 DESC`, params),
  ]);
  return { ...years, pairs: shared.map(({ list, ...row }) => ({ ...row, examples: list ?? [] })), profiles: ids.map((id): ToolProfile => {
    const row = totals.find((item) => item.id === id);
    return { id, companies: row?.companies ?? 0, latest: row?.latest.toISOString() ?? null, strength: { strong: row?.strong ?? 0, good: row?.good ?? 0, light: row?.light ?? 0 },
      dated: row?.dated ?? 0, young: row?.young ?? 0, old: row?.old ?? 0, examples: examples.find((item) => item.vendor_id === id)?.list ?? [],
      sectors: sectors.filter((item) => item.id === id).flatMap((item) => { const label = sectorLabel(item.sector); return label ? [{ id: `sector:${item.sector}`, label, companies: item.companies }] : []; }) };
  }) };
}

export type NeighbourTool = Tool & { category: StackCategory; companies: number };
/** Categorised tools these companies use and the given list lacks, each used by at least `min` of them. */
export async function getNeighbourTools(companyIds: number[], own: number[], min: number): Promise<NeighbourTool[]> {
  if (!companyIds.length) return [];
  return query<NeighbourTool>(`SELECT v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category, COUNT(DISTINCT e.company_id)::int AS companies FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id
    WHERE e.company_id = ${ANY_ID("companies")} AND NOT (v.id = ${ANY_ID("own")}) AND v.stack_category IS NOT NULL GROUP BY v.id HAVING COUNT(DISTINCT e.company_id) >= @min ORDER BY companies DESC, name`,
  { companies: idList(companyIds), own: idList(own), min });
}

/** What companies say they use themselves, without the customers vendors publish. */
const OWN_LISTED = "stack_edges e JOIN vendors v ON v.id = e.vendor_id JOIN companies c ON c.id = e.company_id WHERE v.stack_category IS NOT NULL AND e.kind NOT IN ('case_study', 'logo')";
const LISTED_TOOL = `'id', v.id, 'name', ${V_NAME}, 'slug', ${V_SLUG.replace(/ AS slug$/, "")}, 'domain', v.domain, 'category', v.stack_category`;

/** Every reliable archived vendor list, and the "company:tool" pairs with evidence today. Empty where no history was loaded. */
async function getListCopies(): Promise<{ copies: ListCopy[]; current: Set<string> }> {
  try {
    const rows = await query<{ id: string; company_id: number; page_url: string; captured_at: Date; vendors: number; tools: ListCopy["tools"] | null }>(`
      SELECT s.id, COALESCE(l.target_id, s.company_id)::int AS company_id, s.page_url, s.captured_at, s.vendors,
        (SELECT JSON_AGG(DISTINCT JSONB_BUILD_OBJECT(${LISTED_TOOL}))
         FROM stack_history_vendors hv JOIN vendors listed ON listed.id = hv.vendor_id JOIN vendors v ON v.id = COALESCE(listed.stack_merged_into, listed.id)
         WHERE hv.snapshot_id = s.id AND v.stack_category IS NOT NULL) AS tools
      FROM stack_history_snapshots s LEFT JOIN stack_company_links l ON l.company_id = s.company_id WHERE s.reliable`);
    if (!rows.length) return { copies: [], current: new Set() };
    const today = await query<{ pair: string }>(`SELECT DISTINCT company_id || ':' || vendor_id AS pair FROM stack_edges WHERE company_id IN (SELECT COALESCE(l.target_id, s.company_id) FROM stack_history_snapshots s LEFT JOIN stack_company_links l ON l.company_id = s.company_id)`);
    return { copies: rows.map((row) => ({ companyId: row.company_id, pageUrl: row.page_url, capturedAt: row.captured_at.toISOString(), vendors: row.vendors, tools: row.tools ?? [] })), current: new Set(today.map((row) => row.pair)) };
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") return { copies: [], current: new Set() }; // undefined_table
    throw error;
  }
}

export type Switch = ListChange & { company: CompanyRef };
/** Every same-category change found in archived vendor lists, newest first. */
export async function getSwitches(): Promise<Switch[]> {
  const { copies, current } = await getListCopies();
  const changes = findSwitches(copies, current);
  if (!changes.length) return [];
  const companies = new Map((await getCompanies([...new Set(changes.map((change) => change.companyId))])).map((company) => [company.id, company]));
  return changes.flatMap((change) => { const company = companies.get(change.companyId); return company ? [{ ...change, company }] : []; });
}

/** How many companies still list each tool about two years on. */
export async function getKeptRates(now = new Date()) {
  const { copies, current } = await getListCopies();
  return keptRates(copies, current, now);
}

/** Whose choice each tool is, and which tools for the same job rarely share a stack: both from the lists companies publish themselves. */
export async function getToolMap(now = new Date()): Promise<ToolMap & { rivals: Rivals[] }> {
  const years = generationYears(now);
  const [stacks, tools] = await Promise.all([
    query<ListedStack>(`SELECT c.id AS "companyId", ${FOUNDING_YEAR}::int AS year, ARRAY_AGG(DISTINCT v.id::int) AS tools FROM ${OWN_LISTED} GROUP BY c.id`),
    query<ListedTool>(`SELECT DISTINCT ON (v.id) v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, v.stack_category AS category FROM ${OWN_LISTED}`),
  ]);
  return { ...buildToolMap(stacks, tools, years.youngFrom), rivals: findRivals(stacks, tools, years) };
}

/** Tools and companies at a web address, whichever of a business's domains was typed. */
async function searchDomain(host: string, only: SearchHit["type"] | null) {
  const domains = sameBusinessDomains(host).join(",");
  return query<SearchHit>(`SELECT 'vendor' AS type, v.id::int AS id, ${V_NAME} AS name, ${V_SLUG}, v.domain, COUNT(DISTINCT e.company_id)::int AS count, v.stack_category AS category FROM vendors v JOIN stack_edges e ON e.vendor_id = v.id
      WHERE LOWER(v.domain) = ANY(string_to_array(@domains, ',')) AND (@only::text IS NULL OR @only = 'vendor') GROUP BY v.id
    UNION ALL SELECT 'company', c.id, c.name, ${C_SLUG}, c.website, COUNT(DISTINCT e.vendor_id)::int, NULL FROM companies c JOIN stack_edges e ON e.company_id = c.id
      WHERE ${HOST_OF("c.website")} = ANY(string_to_array(@domains, ',')) AND (@only::text IS NULL OR @only = 'company') GROUP BY c.id ORDER BY count DESC LIMIT 12`, { domains, only });
}

/** Companies a typo or two from the text. Only names of about its length with its first letter are read. */
async function companiesLike(text: string): Promise<SearchHit[]> {
  const word = squash(text), slack = typosAllowed(word.length);
  if (!slack) return [];
  const near = closest(word, await query<{ id: number; name: string }>("SELECT id, name FROM companies WHERE LOWER(name) LIKE @first AND LENGTH(name) BETWEEN @min AND @max",
    { first: `${word[0]}%`, min: word.length - slack, max: word.length + slack + 3 }), 6);
  if (!near.length) return [];
  return query<SearchHit>(`SELECT 'company' AS type, c.id, c.name, ${C_SLUG}, c.website AS domain, COUNT(DISTINCT e.vendor_id)::int AS count, NULL AS category FROM companies c JOIN stack_edges e ON e.company_id = c.id
    WHERE c.id = ${ANY_ID("ids")} GROUP BY c.id ORDER BY count DESC, c.name`, { ids: idList(near.map((row) => row.id)) });
}

const toolHit = (tool: CatalogTool): SearchHit => ({ type: "vendor", id: tool.id, name: tool.name, slug: tool.slug, domain: tool.domain, count: tool.companies, category: tool.category });
type Hrefs = { versus: (tools: CatalogTool[]) => string; companies: (companies: SearchHit[]) => string; find: (uses: CatalogTool[], lacks: CatalogTool[]) => string };

/** Search that reads questions. Links that answer one come first, then the tools and companies it names, then near spellings when nothing matched. */
export async function smartSearch(text: string, only: SearchHit["type"] | null, everyTool: CatalogTool[], hrefs: Hrefs): Promise<(SearchHit | SearchLink)[]> {
  const term = text.trim().slice(0, 120);
  if (!term) return [];
  const junk = junkNames(everyTool), catalog = everyTool.filter((tool) => !junk(tool));
  const intent = parseQuery(term);
  const search = async (words: string) => {
    const hits = await searchGraph(words, only, junk);
    if (hits.length) return hits;
    const tools = only === "company" ? [] : [...new Map([matchTool(words, catalog)?.tool, ...closest(words, catalog, 4)].flatMap((tool) => tool ? [[tool.id, tool] as const] : [])).values()];
    return [...tools.map(toolHit), ...(only === "vendor" ? [] : await companiesLike(words))];
  };
  if (intent.kind === "domain") { const hits = await searchDomain(intent.host, only); return hits.length ? hits : search(intent.host.split(".").at(-2)!); }
  if (only || intent.kind === "plain") {
    const nickname = only === "company" ? null : matchTool(term, catalog);
    const hits = await search(term);
    // "aws" and "postgres" start no tool's name.
    if (nickname?.exact && !hits.some((hit) => hit.type === "vendor" && hit.id === nickname.tool.id)) hits.unshift(toolHit(nickname.tool));
    const categories = only || term.length < 2 ? [] : STACK_CATEGORIES.filter((category) => namesCategory(category, term)).slice(0, 3)
      .map((category): SearchLink => ({ type: "link", kind: "category", label: category.label, href: `/category/${category.id}`, meta: "Category" }));
    return [...categories, ...hits];
  }
  const tools = (typed: string[]) => [...new Map(typed.flatMap((name) => { const found = matchTool(name, catalog); return found ? [[found.tool.id, found.tool] as const] : []; })).values()];
  const list = (items: { name: string }[]) => items.map((item) => item.name).join(", ");

  if (intent.kind === "versus") {
    const found = tools(intent.names).slice(0, 4);
    const links: SearchLink[] = found.length > 1 ? [{ type: "link", kind: "compare", label: found.map((tool) => tool.name).join(" vs "), href: hrefs.versus(found), meta: "Compare tools" }] : [];
    const companies = (await Promise.all(intent.names.slice(0, 4).map(async (name) => (await searchGraph(name, "company")).find((hit) => squash(hit.name) === squash(name))))).filter((hit): hit is SearchHit => Boolean(hit));
    if (companies.length > 1) links.push({ type: "link", kind: "compare", label: companies.map((company) => company.name).join(" vs "), href: hrefs.companies(companies), meta: "Compare companies’ stacks" });
    return [...links, ...found.map(toolHit), ...companies];
  }
  if (intent.kind === "alternatives") {
    const tool = matchTool(intent.name, catalog)?.tool;
    const category = tool ? categoryById(tool.category) : null;
    if (!tool || !category) return search(intent.name);
    const others = alternativesTo(tool, catalog, 6);
    return [
      { type: "link", kind: "category", label: `All ${category.label}`, href: `/category/${category.id}`, meta: `Alternatives to ${tool.name}` },
      ...(others.length ? [{ type: "link" as const, kind: "compare" as const, label: [tool, ...others.slice(0, 2)].map((item) => item.name).join(" vs "), href: hrefs.versus([tool, ...others.slice(0, 2)]), meta: "Compare tools" }] : []),
      ...others.map(toolHit),
    ];
  }
  if (intent.kind === "users") {
    const uses = tools(intent.with), lacks = tools(intent.without).filter((tool) => !uses.includes(tool));
    if (!uses.length) return search(intent.with[0]);
    return [{ type: "link", kind: "find", label: `Companies using ${list(uses)}${lacks.length ? `, not ${list(lacks)}` : ""}`, href: hrefs.find(uses, lacks), meta: "Find companies" }, ...uses.map(toolHit)];
  }
  const named = await search(intent.name);
  return named.length ? named : search(term);
}
