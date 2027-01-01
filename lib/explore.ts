import { gzip } from "node:zlib";
import { promisify } from "node:util";

import { hasDatabaseUrl, query, queryOne } from "./db";
import { getSimilarCompanies } from "./company-details";
import { type ExplorePayload, type ExploreRow, type LogoRow, LOGO_PREFIX } from "./explore-data";
import { batchSortKey } from "./search";
import { logoDomain } from "./stack/logo-domains";
import { TOOL_CATEGORIES } from "./vendor-categories";
import { looksLikeTool, MIN_STACK_COMPANIES } from "./yc-stack";

// What the public Explore page reads: every YC company with the facts YC's directory gives, and
// the names of the tools it publishes. Text taken from company and founder websites is not sent.

export type ExploreCompanyRow = {
  id: number;
  name: string;
  one_liner: string | null;
  batch: string | null;
  status: string | null;
  industry: string | null;
  subindustry: string | null;
  tags: string | null;
  regions: string | null;
  all_locations: string | null;
  team_size: number | null;
  is_hiring: number;
  top_company: number;
  logo: string | null;
  website: string | null;
};
export type ExploreToolRow = { company_id: number; vendor_id: string; name: string; domain: string | null; category: string };

const STATUS_INDEX: Record<string, number> = { Active: 0, Acquired: 1, Public: 2, Inactive: 3 };
const CITY_NAMES: Record<string, string> = { "New York City": "New York", "San Francisco Bay Area": "San Francisco", Bangalore: "Bengaluru" };
const NOT_A_REGION = new Set(["Remote", "Partly Remote", "Fully Remote", "Unspecified", "America / Canada"]);

function names() {
  const index = new Map<string, number>();
  return {
    of(name: string) {
      const known = index.get(name);
      if (known !== undefined) return known;
      index.set(name, index.size);
      return index.size - 1;
    },
    list: () => [...index.keys()],
  };
}

function jsonList(value: string | null): string[] {
  try {
    const list: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string" && item !== "") : [];
  } catch {
    return [];
  }
}

/** "San Francisco, CA, USA; Remote" as its cities. An entry that starts with a state or country code names no city. */
export function citiesOf(locations: string | null) {
  const cities = (locations ?? "").split(";").map((place) => place.trim())
    .filter((place) => place && place !== "Remote" && !/^[A-Z]{2,3}(,|$)/.test(place))
    .map((place) => place.split(",")[0].trim());
  return [...new Set(cities.map((city) => CITY_NAMES[city] ?? city))];
}

function logoOf(row: ExploreCompanyRow) {
  const logo = row.logo ?? "";
  // YC answers "/company/thumb/missing.png" for a company with no logo.
  if (/^https:\/\//.test(logo) && !/missing|placeholder/.test(logo)) return logo.startsWith(LOGO_PREFIX) ? logo.slice(LOGO_PREFIX.length) : logo;
  try {
    return row.website ? `site:${new URL(row.website).hostname}` : "";
  } catch {
    return "";
  }
}

export function buildPayload(companies: ExploreCompanyRow[], toolRows: ExploreToolRow[]): ExplorePayload {
  const order = (batch: string) => {
    const { year, seasonOrder } = batchSortKey(batch);
    return (year ?? 0) * 10 + seasonOrder;
  };
  const batches = [...new Set(companies.flatMap((row) => (row.batch && batchSortKey(row.batch).year ? [row.batch] : [])))].sort((a, b) => order(a) - order(b));
  const batchIndex = new Map(batches.map((batch, index) => [batch, index]));

  const vendors = new Map<string, ExploreToolRow & { companies: Set<number> }>();
  for (const row of toolRows) {
    const vendor = vendors.get(row.vendor_id) ?? { ...row, companies: new Set<number>() };
    vendor.companies.add(row.company_id);
    vendors.set(row.vendor_id, vendor);
  }
  const tools = [...vendors.values()]
    .filter((vendor) => vendor.companies.size >= MIN_STACK_COMPANIES && looksLikeTool(vendor.name, vendor.domain))
    .sort((a, b) => b.companies.size - a.companies.size || a.name.localeCompare(b.name));
  const toolsOf = new Map<number, number[]>();
  tools.forEach((tool, index) => tool.companies.forEach((id) => toolsOf.set(id, [...(toolsOf.get(id) ?? []), index])));
  const withList = new Set(toolRows.map((row) => row.company_id));
  const usedCategories = new Set(tools.map((tool) => tool.category));

  const [industries, subs, tags, places, regions] = [names(), names(), names(), names(), names()];
  const rows = companies.map((row): ExploreRow => {
    const regionNames = jsonList(row.regions);
    const industry = row.industry && row.industry !== "Unspecified" ? row.industry : null;
    const sub = industry && row.subindustry?.includes("->") ? row.subindustry.split("->").pop()!.trim() : null;
    return [
      row.id, row.name, row.one_liner ?? "",
      batchIndex.get(row.batch ?? "") ?? -1,
      STATUS_INDEX[row.status ?? ""] ?? 0,
      industry ? industries.of(industry) : -1,
      sub ? subs.of(`${industry}|${sub}`) : -1,
      [...new Set(jsonList(row.tags))].map(tags.of),
      citiesOf(row.all_locations).map(places.of),
      [...new Set(regionNames)].filter((region) => !NOT_A_REGION.has(region)).map(regions.of),
      regionNames.includes("Fully Remote") ? 2 : regionNames.includes("Partly Remote") || regionNames.includes("Remote") ? 1 : 0,
      Math.max(0, row.team_size ?? 0),
      row.is_hiring ? 1 : 0, row.top_company ? 1 : 0,
      toolsOf.get(row.id) ?? [], withList.has(row.id) ? 1 : 0,
    ];
  });
  return {
    batches, industries: industries.list(), subs: subs.list(), tags: tags.list(), places: places.list(), regions: regions.list(),
    tools: tools.map(({ name, domain, category }) => ({ name, domain: logoDomain(name, domain), category })),
    categories: TOOL_CATEGORIES.filter((category) => usedCategories.has(category.key)).map((category) => [category.key, category.label]),
    rows,
  };
}

export function buildLogos(companies: ExploreCompanyRow[]): LogoRow[] {
  return companies.flatMap((row): LogoRow[] => {
    const logo = logoOf(row);
    return logo ? [[row.id, logo]] : [];
  });
}

async function loadPayload() {
  const [companies, tools] = await Promise.all([
    query<ExploreCompanyRow>(`
      SELECT id, name, one_liner, batch, status, industry, subindustry, tags, regions, all_locations, team_size,
        COALESCE(is_hiring, 0) AS is_hiring, COALESCE(top_company, 0) AS top_company, small_logo_thumb_url AS logo, website
      FROM companies WHERE source_kind = 'yc' ORDER BY id`),
    // Spellings of one vendor count as the vendor they were merged into, as on the tech stack pages.
    query<ExploreToolRow>(`
      SELECT DISTINCT cv.company_id, t.id::text AS vendor_id, COALESCE(NULLIF(t.stack_name, ''), t.canonical_name) AS name,
        NULLIF(t.domain, '') AS domain, COALESCE(t.stack_category, 'other') AS category
      FROM company_vendors cv
      JOIN companies c ON c.id = cv.company_id AND c.source_kind = 'yc'
      JOIN vendors v ON v.id = cv.vendor_id
      JOIN vendors t ON t.id = COALESCE(v.stack_merged_into, v.id)`),
  ]);
  return { payload: buildPayload(companies, tools), logos: buildLogos(companies) };
}

const TTL_MS = 10 * 60 * 1000;
type Body = { text: string; gzip: Uint8Array<ArrayBuffer> };
type Loaded = { at: number; companies: Body; logos: Body; ids: Set<number>; firstYear: number | null };
const zip = promisify(gzip);
/** Compressed once here: Next.js sends a route's answer as it is, and this one is 780 KB plain and a third of that zipped. */
async function toBody(value: unknown): Promise<Body> {
  const text = JSON.stringify(value);
  return { text, gzip: new Uint8Array(await zip(text)) };
}

let cache: Loaded | null = null;
let loading: Promise<Loaded> | null = null;

/** One copy per server, shared by every visitor. A refresh runs once however many ask, and a failed one keeps the last copy. */
async function getLoaded(): Promise<Loaded | null> {
  if (!hasDatabaseUrl()) return null;
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  loading ??= loadPayload()
    .then(async ({ payload, logos }) => {
      cache = {
        at: Date.now(),
        companies: await toBody(payload),
        logos: await toBody(logos),
        ids: new Set(payload.rows.map((row) => row[0])),
        firstYear: payload.batches.length > 0 ? batchSortKey(payload.batches[0]).year : null,
      };
      return cache;
    })
    .finally(() => { loading = null; });
  // An old copy is good enough to answer with while the new one is read.
  if (cache) {
    loading.catch((error) => console.error("[explore] refresh failed", error));
    return cache;
  }
  return loading;
}

/** The answer for one of the page's two data requests, or a 503 that nothing may cache. */
export async function exploreResponse(request: Request, part: "companies" | "logos") {
  try {
    const loaded = await getLoaded();
    if (loaded) {
      const zipped = /\bgzip\b/.test(request.headers.get("accept-encoding") ?? "");
      return new Response(zipped ? loaded[part].gzip : loaded[part].text, {
        headers: {
          ...(zipped ? { "Content-Encoding": "gzip" } : {}),
          Vary: "Accept-Encoding",
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=3600",
        },
      });
    }
  } catch (error) {
    console.error("[explore] failed to load", error);
  }
  return Response.json({ error: "Could not load companies" }, { status: 503, headers: { "Cache-Control": "no-store" } });
}

export async function getExploreTotals() {
  try {
    const loaded = await getLoaded();
    return loaded ? { companies: loaded.ids.size, firstYear: loaded.firstYear } : null;
  } catch (error) {
    console.error("[explore] failed to load", error);
    return null;
  }
}

export type ExploreCompanyDetail = {
  description: string;
  founders: { id: number; name: string; title: string | null }[];
  /** Ids, nearest first. Some may be outside YC, which the page does not list. */
  similar: number[];
};

const MAX_DESCRIPTION = 700;

/** What the side panel adds to the row: YC's own description, founder names and titles, and the nearest companies. */
export async function getExploreCompany(id: number): Promise<ExploreCompanyDetail | null> {
  if (!(await getLoaded())?.ids.has(id)) return null;
  const [company, founders, similar] = await Promise.all([
    queryOne<{ long_description: string | null }>(`SELECT long_description FROM companies WHERE id = @id`, { id }),
    query<{ id: string; name: string; title: string | null }>(
      `SELECT id::text, full_name AS name, title FROM founders WHERE company_id = @id ORDER BY is_active DESC, id LIMIT 12`, { id }),
    getSimilarCompanies(id, 12).catch(() => []),
  ]);
  const text = (company?.long_description ?? "").trim();
  return {
    description: text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION).replace(/\s+\S*$/, "")}…` : text,
    founders: founders.map((founder) => ({ ...founder, id: Number(founder.id) })),
    similar: similar.map((other) => other.id),
  };
}
