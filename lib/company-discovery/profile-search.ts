import { getDomainWithoutSuffix } from "tldts";
import { getDb } from "../db";
import { exaSearch, type ExaSearchResult } from "../exa";
import { companyDomain } from "./extract";

// Most publisher list entries carry a LinkedIn company profile but no website,
// and LinkedIn rarely serves the profile's Website field to an automated
// browser. Web search is the fallback: a result is accepted only when its
// registrable domain matches the company name, never on rank alone.

const NON_COMPANY_DOMAINS = new Set([
  "wikipedia.org", "wikidata.org", "glassdoor.com", "indeed.com", "bloomberg.com", "reuters.com", "pitchbook.com",
  "zoominfo.com", "tracxn.com", "cbinsights.com", "dnb.com", "owler.com", "craft.co", "wellfound.com", "angel.co",
  "ycombinator.com", "github.com", "medium.com", "substack.com", "techcrunch.com", "apollo.io", "rocketreach.co",
  "producthunt.com", "g2.com", "capterra.com", "trustpilot.com", "builtin.com", "theorg.com", "signalhire.com",
  "lusha.com", "f6s.com", "dealroom.co", "golden.com", "tiktok.com", "threads.net", "apps.apple.com", "play.google.com",
]);

// Words that rarely appear in a company's domain, so "Acme Technologies Inc"
// still matches acme.com.
const GENERIC_WORDS = new Set([
  "the", "inc", "incorporated", "llc", "ltd", "limited", "plc", "corp", "corporation", "co", "company", "gmbh", "ag",
  "sa", "sas", "sl", "srl", "spa", "bv", "nv", "ab", "as", "oy", "pte", "pty", "group", "holding", "holdings",
  "technologies", "technology", "tech", "labs", "lab", "and", "de", "of",
]);

const DOMAIN_PREFIXES = new Set(["get", "try", "use", "join", "hello", "go", "my", "the", "with", "meet"]);
const DOMAIN_SUFFIXES = new Set(["hq", "app", "ai", "io", "inc", "co", "group", "labs", "lab", "tech", "global", "corp", "bank", "health", "home", "official", "online", "us", "usa", "uk"]);

function nameTokens(name: string) {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en")
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** True when a registrable domain plausibly belongs to a company of this name. */
export function domainMatchesName(name: string, domain: string) {
  const labelWithHyphens = (getDomainWithoutSuffix(domain, { allowPrivateDomains: true }) ?? "").toLocaleLowerCase("en");
  const label = labelWithHyphens.replaceAll("-", "");
  if (label.length < 2) return false;
  const tokens = nameTokens(name);
  const core = tokens.filter((token) => !GENERIC_WORDS.has(token));
  const full = tokens.join("");
  const coreJoined = core.join("");
  if (!coreJoined) return false;
  if (label === full || label === coreJoined) return true;
  // getacme.com, acmehq.com, acme-ai.com; not kochava.com for "Koch".
  if (coreJoined.length >= 3) {
    if (label.startsWith(coreJoined) && DOMAIN_SUFFIXES.has(label.slice(coreJoined.length))) return true;
    if (label.endsWith(coreJoined) && DOMAIN_PREFIXES.has(label.slice(0, -coreJoined.length))) return true;
    if (labelWithHyphens.split("-")[0] === coreJoined) return true;
  }
  // "Acme Robotics" at acmerobo.com, but not a short prefix such as "ac".
  if (label.length >= 5 && coreJoined.startsWith(label) && label.length >= coreJoined.length * 0.6) return true;
  // "Arab African International Bank" at aaib.com
  if (core.length >= 3 && label === core.map((token) => token[0]).join("")) return true;
  if (tokens.length >= 3 && label === tokens.filter((token) => !["the", "and", "of", "de"].includes(token)).map((token) => token[0]).join("")) return true;
  // "Caju Benefícios" at caju.com.br
  if (core.length >= 2 && core[0].length >= 4 && label === core[0]) return true;
  // "Qube Research & Technologies" at qube-rt.com
  const firstSegment = labelWithHyphens.split("-")[0];
  if (core.length >= 2 && core[0].length >= 4 && firstSegment === core[0] && labelWithHyphens.includes("-")) return true;
  return false;
}

/** Alternative names from a LinkedIn company profile slug, e.g. oversonic-robotics-group. */
export function profileSlugName(profileUrl: string) {
  try {
    const slug = decodeURIComponent(new URL(profileUrl).pathname.split("/").filter(Boolean)[1] ?? "");
    return /[a-z]/i.test(slug) && !/^\d+$/.test(slug) ? slug.replace(/[-_]+/g, " ").trim() : null;
  } catch { return null; }
}

/** LinkedIn list entries carry "Name Industry City, Region" next to the profile link. */
export function linkedInEntryContext(evidence: string | null) {
  const match = evidence?.match(/###\s*\[\s*([^\]]{3,200}?)\s*\]\(https?:\/\/(?:www\.)?linkedin\.com\/company\//);
  return match ? match[1].replace(/\s+/g, " ").trim() : null;
}

/** Names a matching domain may use: the listed name, the profile slug and a short alias such as "(LOVB)". */
export function profileNameCandidates(name: string, profileUrl: string, context: string | null) {
  const aliases = [...`${name} ${context ?? ""}`.matchAll(/\(([\p{L}\p{N}][\p{L}\p{N} .&-]{1,30})\)/gu)].map((match) => match[1]);
  // "WIZ.AI" or "Beacon.li": the listed name is itself a domain.
  const domainLike = name.match(/^([\p{L}\p{N}-]{2,})\.[a-z]{2,6}$/iu)?.[1] ?? null;
  return [name, profileSlugName(profileUrl), domainLike, ...aliases];
}

export function pickCompanyWebsite(names: string | Array<string | null>, results: ExaSearchResult[]) {
  const candidates = (Array.isArray(names) ? names : [names]).filter((name): name is string => Boolean(name));
  // Results stay in search-relevance order: the first plausible match wins.
  for (const result of results) {
    const domain = companyDomain(result.url);
    if (!domain || NON_COMPANY_DOMAINS.has(domain) || !candidates.some((name) => domainMatchesName(name, domain))) continue;
    const url = new URL(result.url);
    // A campaign or product subdomain (rethink-transactions.worldline.com)
    // stands in for the company's main site.
    const host = url.hostname === domain || url.hostname === `www.${domain}` ? url.hostname : domain;
    return { website: `https://${host}/`, domain, source: result };
  }
  return null;
}

export function profileSearchQuery(name: string, region: string | null, context: string | null = null) {
  const subject = context ? (context.toLocaleLowerCase("en").includes(name.toLocaleLowerCase("en")) ? context : `${name} ${context}`) : name;
  return `${subject}${region ? ` (${region})` : ""} official company website`;
}

export async function resolveProfileWebsitesBySearch(limit: number, search: typeof exaSearch = exaSearch) {
  const db = getDb();
  const due = (await db.query<{ profile_url: string; company_name: string; evidence: string | null; region: string | null }>(`
    SELECT p.profile_url, m.company_name, m.evidence, s.region
    FROM company_profile_websites p
    JOIN LATERAL (
      SELECT company_name, evidence, source_url FROM company_list_memberships
      WHERE profile_url = p.profile_url ORDER BY last_seen_at DESC LIMIT 1
    ) m ON TRUE
    LEFT JOIN company_list_sources s ON s.url = m.source_url
    WHERE p.website IS NULL AND p.search_next_check_at <= NOW()
    ORDER BY p.search_next_check_at, p.profile_url
    LIMIT $1`, [limit])).rows;
  let attempted = 0;
  let resolved = 0;
  let errors = 0;
  let consecutiveErrors = 0;
  const sources = new Set<string>();
  for (const row of due) {
    // A provider outage or exhausted credits should not burn the whole batch.
    if (consecutiveErrors >= 3) break;
    attempted++;
    const context = linkedInEntryContext(row.evidence);
    const query = profileSearchQuery(row.company_name, row.region, context);
    let results: ExaSearchResult[];
    try {
      results = (await search(query, { numResults: 5, category: "company", signal: AbortSignal.timeout(30_000) })).results;
      consecutiveErrors = 0;
    } catch {
      errors++;
      consecutiveErrors++;
      await db.query(`UPDATE company_profile_websites SET search_checked_at=NOW(),
        search_next_check_at=NOW()+INTERVAL '1 day' WHERE profile_url=$1`, [row.profile_url]);
      continue;
    }
    const match = pickCompanyWebsite(profileNameCandidates(row.company_name, row.profile_url, context), results);
    if (!match) {
      await db.query(`UPDATE company_profile_websites SET search_checked_at=NOW(),
        search_next_check_at=NOW()+INTERVAL '30 days' WHERE profile_url=$1`, [row.profile_url]);
      continue;
    }
    const evidence = `Search "${query}" matched ${match.domain}: ${(match.source.title ?? "").slice(0, 200)} <${match.source.url.slice(0, 500)}>`;
    // WHERE website IS NULL: a concurrent LinkedIn profile resolution wins.
    const updated = await db.query(`UPDATE company_profile_websites SET website=$2,evidence=$3,resolved_via='search',
      search_checked_at=NOW(),search_next_check_at='infinity',last_error=NULL,next_check_at=NOW()+INTERVAL '180 days'
      WHERE profile_url=$1 AND website IS NULL`, [row.profile_url, match.website, evidence]);
    if (!updated.rowCount) continue;
    resolved++;
    const memberships = (await db.query<{ source_url: string }>(
      "SELECT DISTINCT source_url FROM company_list_memberships WHERE profile_url=$1", [row.profile_url])).rows;
    for (const membership of memberships) sources.add(membership.source_url);
  }
  return { attempted, resolved, errors, sources };
}
