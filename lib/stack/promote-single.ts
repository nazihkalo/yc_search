import { getDomain } from "tldts";

import { companyDomain, normalizedName } from "../company-discovery/extract";

// Companies that exactly one vendor publishes as a customer, with a link to the
// customer's own site. promoteCustomers waits for two vendors to agree; this
// path admits a single vendor's word, so it checks each site first: the domain
// must answer, must not be parked, and must not hand off to another company's
// domain (usually an acquirer).

export type HeldEvidence = { customer_name: string; customer_domain: string; vendor_id: string; vendor: string | null };
export type Candidate = { name: string; domain: string; vendor: string | null };

// Hosts that serve many unrelated sites, and public institutions, which are not companies.
const SHARED_HOST = /^(github\.io|notion\.site|webflow\.io|vercel\.app|netlify\.app|herokuapp\.com|substack\.com|medium\.com|carrd\.co|framer\.website|wixsite\.com|wordpress\.com|blogspot\.com|squarespace\.com|myshopify\.com|google\.com|apple\.com)$/;
const INSTITUTION = /\.(gov|mil|edu)(\.[a-z]{2})?$|\.(ac|gov|govt|edu|k12)\.[a-z]{2}$|^(gov|edu)\.[a-z]{2}$/;
/** A government, military or university domain: a public institution, not a company. */
export const isInstitution = (domain: string) => INSTITUTION.test(domain);
// Labels a story page sometimes leaves in front of the customer's name.
const STORY_PREFIX = /^(success case|case study|customer story|customer|story)[:\s-]+/i;

/** Picks domains that one vendor names, skipping hosts and names the index already has. */
export function selectSingleVendorCustomers(rows: HeldEvidence[], knownDomains: Set<string>, knownNames: Set<string>) {
  const byDomain = new Map<string, { names: Map<string, number>; vendors: Map<string, string | null> }>();
  for (const row of rows) {
    const entry = byDomain.get(row.customer_domain) ?? { names: new Map(), vendors: new Map() };
    entry.names.set(row.customer_name, (entry.names.get(row.customer_name) ?? 0) + 1);
    entry.vendors.set(row.vendor_id, row.vendor);
    byDomain.set(row.customer_domain, entry);
  }
  const skipped = { several_vendors: 0, not_a_company_site: 0, institution: 0, domain_exists: 0, name_exists: 0 };
  const names = new Set(knownNames);
  const picked: Candidate[] = [];
  for (const [rawDomain, entry] of byDomain) {
    // Two or more vendors: promoteCustomers already handles these.
    if (entry.vendors.size !== 1) { skipped.several_vendors++; continue; }
    const domain = companyDomain(`https://${rawDomain}`);
    // someone.github.io is its own domain to companyDomain; the host it sits on is github.io.
    if (!domain || domain !== rawDomain || SHARED_HOST.test(getDomain(domain) ?? domain)) { skipped.not_a_company_site++; continue; }
    if (isInstitution(domain)) { skipped.institution++; continue; }
    if (knownDomains.has(domain)) { skipped.domain_exists++; continue; }
    const name = [...entry.names].sort((a, b) => b[1] - a[1] || Number(/[A-Z]/.test(b[0])) - Number(/[A-Z]/.test(a[0])))[0][0]
      .replace(STORY_PREFIX, "").trim();
    const key = normalizedName(name);
    if (!key || names.has(key)) { skipped.name_exists++; continue; }
    names.add(key);
    picked.push({ name, domain, vendor: [...entry.vendors.values()][0] });
  }
  return { picked, skipped };
}

/** True when a stored name is only the site's address, such as "orbussoftware" for orbussoftware.com. */
export function isDomainSlug(name: string, domain: string) {
  const label = domain.split(".")[0];
  return name === name.toLowerCase() && normalizedName(name) === normalizedName(label);
}

const decode = (value: string) => value.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/&#8211;|&ndash;/g, "–").replace(/&#8212;|&mdash;/g, "—").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/**
 * A readable name for a company whose stored name is its domain label: the words
 * of the homepage title that spell the label ("Orbus Software | Enterprise…" gives
 * "Orbus Software", "Stock Photos from 123RF" gives "123RF"). A whole part of the
 * title is preferred to a run of words inside one. Null when nothing matches.
 */
export function nameFromTitle(title: string, domain: string) {
  const label = normalizedName(domain.split(".")[0]);
  if (!label) return null;
  const parts = decode(title).split(/\s+[|–—:·-]\s+|\s*[|–—·]\s*/).map((part) => part.trim()).filter(Boolean);
  const whole = parts.find((part) => normalizedName(part) === label);
  if (whole) return whole;
  for (const part of parts) {
    const words = part.split(" ");
    for (let start = 0; start < words.length; start++) {
      let spelled = "";
      for (let end = start; end < words.length && spelled.length < label.length; end++) {
        spelled += normalizedName(words[end]);
        if (spelled === label) return words.slice(start, end + 1).join(" ").replace(/^[^\p{L}\p{N}#]+|[^\p{L}\p{N}]+$/gu, "");
      }
    }
  }
  return null;
}

export type SiteCheck = { status: "live" | "blocked" | "dead" | "parked" | "moved" | "error"; title: string; finalDomain: string | null };
const PARKED = /(domain (is )?for sale|buy this domain|this domain may be for sale|parked free|hugedomains\.com|sedo\.com\/|dan\.com\/)/i;

/** Fetches a candidate's homepage and says whether it is a live site of its own. */
export async function checkSite(domain: string, fetchImpl: typeof fetch = fetch, timeoutMs = 12_000): Promise<SiteCheck> {
  let lastError: unknown = null;
  for (const url of [`https://${domain}`, `http://${domain}`]) {
    try {
      const response = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" } });
      const html = (await response.text()).slice(0, 200_000);
      const title = decode(html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? "").slice(0, 200);
      const finalDomain = getDomain(new URL(response.url || url).hostname) ?? null;
      if (finalDomain && finalDomain !== domain) return { status: "moved", title, finalDomain };
      if (PARKED.test(html)) return { status: "parked", title, finalDomain };
      if (response.ok) return { status: "live", title, finalDomain };
      // A bot wall still means someone runs the site.
      if ([401, 403, 429, 503].includes(response.status)) return { status: "blocked", title, finalDomain };
      return { status: "dead", title, finalDomain };
    } catch (error) { lastError = error; }
  }
  const cause = String((lastError as { cause?: unknown })?.cause ?? lastError);
  return { status: /ENOTFOUND/.test(cause) ? "dead" : "error", title: "", finalDomain: null };
}
