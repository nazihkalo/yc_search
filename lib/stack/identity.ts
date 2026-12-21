import { load } from "cheerio";
import { getDomain } from "tldts";

import { execute, query } from "../db";
import { ScrapeRateLimitError } from "../scrape-policy";
import { fetchPage } from "./crawl";
import { sameBusinessDomains } from "./domains";
import type { IndexedCompany } from "./extract";
import { displayName, loadMergeState, nameParts, namesLegalEntity, planSiteChecks, strict } from "./merge";
import { enqueue } from "./queue";

// Identity that a name cannot settle is settled by a website.
//
// Companies: a company's site that now lands on another company's site was
// renamed or bought (visly.app leads to figma.com). What the crawler read
// there belongs to the other company, so the first counts as the second.
//
// Vendors: "Hetzner Online GmbH" may or may not be the vendor "Hetzner". It is
// when Hetzner's own site prints that name as its legal entity.

const RECHECK_DAYS = 30;
// Sites that host many unrelated companies. Landing on one says nothing about who owns the company.
const PLATFORMS = /^(github\.(io|com)|notion\.(site|so)|webflow\.(io|com)|vercel\.(app|com)|netlify\.(app|com)|herokuapp\.com|substack\.com|linkedin\.com|google\.com|apple\.com|medium\.com|carrd\.co|framer\.(website|com)|wixsite\.com|wix\.com|squarespace\.com|shopify\.com|myshopify\.com|linktr\.ee|calendly\.com|typeform\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|youtube\.com|crunchbase\.com|ycombinator\.com|producthunt\.com|godaddy\.com|sedo\.com|dan\.com|hugedomains\.com|afternic\.com|bit\.ly|microsoft\.com|amazon\.com|cloudflare\.com)$/;

export const domainOf = (website: string | null) => {
  if (!website) return null;
  try { return getDomain(new URL(/^https?:/i.test(website) ? website : `https://${website}`).hostname); } catch { return null; }
};
const plain = (value: string) => value.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();

export type CompanyRelation = "same" | "acquired";
export type IdentityCompany = { id: number; name: string; domain: string | null; status: string | null; tools: number };
export type CompanySite = { finalDomain: string | null; finalUrl: string | null };
export type CompanyLink = { target: number; relation: CompanyRelation; method: "domain" | "redirect" | "manual"; confidence: number; evidence: string | null };
export type CompanyOverride = { target: number | null; relation: CompanyRelation };

/**
 * Which company each company counts as. Two rows with one name and one domain
 * are the same company indexed twice. A company whose website now lands on
 * another indexed company's site counts as that company: on its front page
 * for any company, anywhere on it for one marked as acquired.
 */
export function planCompanyLinks(companies: IdentityCompany[], sites: Map<number, CompanySite>, overrides: Map<number, CompanyOverride> = new Map()) {
  const links = new Map<number, CompanyLink>();
  const free = (company: IdentityCompany) => !overrides.has(company.id);
  for (const [id, override] of overrides) if (override.target !== null && override.target !== id) links.set(id, { target: override.target, relation: override.relation, method: "manual", confidence: 1, evidence: null });
  const best = (a: IdentityCompany, b: IdentityCompany) => b.tools - a.tools || Number(b.id > 0) - Number(a.id > 0) || Math.abs(a.id) - Math.abs(b.id);
  // The owner of each domain: the best documented company there. Others with its name are the same company.
  const owners = new Map<string, IdentityCompany>();
  const crowded = new Set<string>();
  for (const company of [...companies].sort(best)) {
    if (!company.domain || PLATFORMS.test(company.domain) || links.has(company.id)) continue;
    const owner = owners.get(company.domain);
    if (!owner) { owners.set(company.domain, company); continue; }
    if (plain(company.name) === plain(owner.name)) { if (free(company)) links.set(company.id, { target: owner.id, relation: "same", method: "domain", confidence: 0.99, evidence: company.domain }); }
    // Different companies on one domain: nobody can be said to own it.
    else crowded.add(company.domain);
  }
  for (const company of companies) {
    const site = sites.get(company.id);
    if (!free(company) || links.has(company.id) || !company.domain || !site?.finalDomain || !site.finalUrl) continue;
    if (site.finalDomain === company.domain || PLATFORMS.test(site.finalDomain) || crowded.has(site.finalDomain)) continue;
    const owner = owners.get(site.finalDomain);
    if (!owner || owner.id === company.id || overrides.get(owner.id)?.target === company.id) continue;
    let path = "/";
    try { path = new URL(site.finalUrl).pathname.replace(/\/+$/, "") || "/"; } catch { continue; }
    const acquired = /acquired/i.test(company.status ?? "");
    // A deep link (a profile on someone's site, an announcement) is only trusted for a company known to have been bought.
    if (path !== "/" && !acquired) continue;
    const [a, b] = [plain(company.name), plain(owner.name)];
    links.set(company.id, { target: owner.id, relation: a.startsWith(b) || b.startsWith(a) ? "same" : "acquired", method: "redirect", confidence: path === "/" ? 0.97 : 0.9, evidence: site.finalUrl });
  }
  // The view reads one step, so a link never points at a company that is itself linked.
  for (const [from, link] of links) {
    let end = link.target;
    for (let hops = 0; links.has(end) && hops < 10; hops++) end = links.get(end)!.target;
    if (end === from) links.delete(from); else link.target = end;
  }
  return links;
}

async function loadCompanies() {
  const [rows, sites, stored] = await Promise.all([
    query<{ id: number; name: string; website: string | null; status: string | null; tools: number }>(`
      SELECT c.id, c.name, c.website, c.status,
        ((SELECT COUNT(DISTINCT cv.vendor_id) FROM company_vendors cv WHERE cv.company_id = c.id) + (SELECT COUNT(DISTINCT e.vendor_id) FROM stack_customer_evidence e WHERE e.company_id = c.id AND e.gone_at IS NULL))::int AS tools
      FROM companies c WHERE c.website IS NOT NULL AND c.website <> ''`),
    query<{ company_id: number; final_domain: string | null; final_url: string | null }>("SELECT company_id, final_domain, final_url FROM stack_company_sites WHERE error IS NULL"),
    query<{ company_id: number; target_id: number | null; relation: CompanyRelation; method: string; evidence: string | null }>("SELECT company_id, target_id, relation, method, evidence FROM stack_company_links"),
  ]);
  return {
    companies: rows.map((row): IdentityCompany => ({ id: row.id, name: row.name, domain: domainOf(row.website), status: row.status, tools: row.tools })),
    sites: new Map(sites.map((site): [number, CompanySite] => [site.company_id, { finalDomain: site.final_domain, finalUrl: site.final_url }])),
    overrides: new Map(stored.filter((link) => link.method === "manual").map((link): [number, CompanyOverride] => [link.company_id, { target: link.target_id, relation: link.relation }])),
    stored,
  };
}

/**
 * The company index as the customer matcher should see it. A company that
 * counts as another is listed under that company, so the same company indexed
 * twice no longer looks like two claimants to one domain. A company whose
 * site moved to an address that carries its own name ("thatch.ai" to
 * "thatch.com") is also listed under the new address.
 */
export function identityEntries(companies: { id: number; name: string; website: string | null }[], links: Map<number, number>, sites: Map<number, CompanySite>,
  aliases: Map<number, string[]> = new Map()): IndexedCompany[] {
  const owned = new Set(companies.map((company) => domainOf(company.website)).filter(Boolean));
  const entries: IndexedCompany[] = [];
  for (const company of companies) {
    const id = links.get(company.id) ?? company.id;
    entries.push({ id, name: company.name, website: company.website });
    // Other domains of the same business: recorded aliases, and hand-checked DOMAIN_GROUPS.
    // A domain another company is indexed under stays that company's.
    const own = domainOf(company.website);
    const extra = new Set([...(aliases.get(company.id) ?? []), ...(own ? sameBusinessDomains(own).slice(1) : [])]);
    for (const domain of extra) if (domain !== own && !owned.has(domain)) entries.push({ id, name: company.name, website: `https://${domain}` });
    const site = sites.get(company.id);
    if (!site?.finalDomain || !site.finalUrl || !own || site.finalDomain === own || PLATFORMS.test(site.finalDomain) || owned.has(site.finalDomain)) continue;
    let root = false;
    try { root = (new URL(site.finalUrl).pathname.replace(/\/+$/, "") || "/") === "/"; } catch { /* unusable address */ }
    const [label, name] = [plain(site.finalDomain.split(".")[0]).replace(/ /g, ""), plain(company.name).replace(/ /g, "")];
    // Only a move that keeps the name is the same company: a site sold to a stranger is not.
    if (root && label.length >= 3 && (name.startsWith(label) || label.startsWith(name))) entries.push({ id, name: company.name, website: `https://${site.finalDomain}` });
  }
  return entries;
}

export async function indexedCompanies() {
  const [companies, links, sites, domains] = await Promise.all([
    query<{ id: number; name: string; website: string | null }>("SELECT id, name, website FROM companies"),
    query<{ company_id: number; target_id: number }>("SELECT company_id, target_id FROM stack_company_links WHERE target_id IS NOT NULL"),
    query<{ company_id: number; final_domain: string | null; final_url: string | null }>("SELECT company_id, final_domain, final_url FROM stack_company_sites WHERE error IS NULL AND final_domain IS DISTINCT FROM domain"),
    query<{ company_id: number; domain: string }>("SELECT company_id, domain FROM stack_company_domains"),
  ]);
  const aliases = new Map<number, string[]>();
  for (const row of domains) aliases.set(row.company_id, [...(aliases.get(row.company_id) ?? []), row.domain]);
  return identityEntries(companies, new Map(links.map((link) => [link.company_id, link.target_id])), new Map(sites.map((site): [number, CompanySite] => [site.company_id, { finalDomain: site.final_domain, finalUrl: site.final_url }])), aliases);
}

/** Recomputes which companies count as another; safe to run at any time. A person's rows are never touched. */
export async function resolveCompanies() {
  const { companies, sites, overrides, stored } = await loadCompanies();
  const plan = planCompanyLinks(companies, sites, overrides);
  const recorded = new Map(stored.filter((link) => link.method !== "manual").map((link) => [link.company_id, link]));
  let changed = 0;
  for (const [id, link] of plan) {
    if (link.method === "manual") continue;
    const before = recorded.get(id);
    recorded.delete(id);
    if (before && before.target_id === link.target && before.method === link.method && before.relation === link.relation && before.evidence === link.evidence) continue;
    await execute(`INSERT INTO stack_company_links (company_id, target_id, relation, method, confidence, evidence) VALUES (@id, @target, @relation, @method, @confidence, @evidence)
      ON CONFLICT (company_id) DO UPDATE SET target_id = EXCLUDED.target_id, relation = EXCLUDED.relation, method = EXCLUDED.method, confidence = EXCLUDED.confidence, evidence = EXCLUDED.evidence, decided_at = NOW()
      WHERE stack_company_links.method <> 'manual'`, { id, ...link });
    changed++;
  }
  for (const id of recorded.keys()) { await execute("DELETE FROM stack_company_links WHERE company_id = @id AND method <> 'manual'", { id }); changed++; }
  return { linked: plan.size, changed };
}

/** Follows one company's website and records where it lands. A dead or closed site is recorded, not retried. */
export async function checkCompanySite(companyId: number) {
  const company = (await query<{ website: string | null }>("SELECT website FROM companies WHERE id = @id", { id: companyId }))[0];
  const domain = domainOf(company?.website ?? null);
  if (!company?.website || !domain) return { changed: false, result: { skipped: "no website" } };
  let finalUrl: string | null = null, error: string | null = null;
  try { finalUrl = (await fetchPage(/^https?:/i.test(company.website) ? company.website : `https://${company.website}`, 200_000)).url; }
  catch (failure) { if (failure instanceof ScrapeRateLimitError) throw failure; error = (failure instanceof Error ? failure.message : String(failure)).slice(0, 200); }
  const finalDomain = domainOf(finalUrl);
  await execute(`INSERT INTO stack_company_sites (company_id, domain, final_url, final_domain, error) VALUES (@id, @domain, @finalUrl, @finalDomain, @error)
    ON CONFLICT (company_id) DO UPDATE SET domain = EXCLUDED.domain, final_url = EXCLUDED.final_url, final_domain = EXCLUDED.final_domain, error = EXCLUDED.error, checked_at = NOW()`,
  { id: companyId, domain, finalUrl, finalDomain, error });
  const moved = Boolean(finalDomain && finalDomain !== domain);
  return { changed: moved, result: error ? { error } : { domain, finalDomain, moved } };
}

/** Records a person's decision about one company, then recomputes. `into` null keeps it on its own; "rules" hands it back. */
export async function overrideCompany(company: string, into: string | null | "rules", relation: CompanyRelation = "same", note: string | null = null) {
  const named = async (reference: string) => {
    const rows = /^-?\d+$/.test(reference) ? await query<{ id: number; name: string }>("SELECT id, name FROM companies WHERE id = @id", { id: Number(reference) })
      : await query<{ id: number; name: string }>(`SELECT c.id, c.name FROM companies c WHERE LOWER(c.name) = LOWER(@name)
          OR c.id IN (SELECT entity_id FROM stack_slugs WHERE kind = 'company' AND slug = LOWER(@name)) ORDER BY c.id`, { name: reference.trim() });
    if (rows.length !== 1) throw new Error(rows.length ? `${rows.length} companies match "${reference}"; use an id: ${rows.map((row) => row.id).join(", ")}` : `No company matches "${reference}"`);
    return rows[0];
  };
  const from = await named(company);
  if (into === "rules") await execute("DELETE FROM stack_company_links WHERE company_id = @id AND method = 'manual'", { id: from.id });
  else {
    const target = into === null ? null : await named(into);
    if (target?.id === from.id) throw new Error("A company cannot be merged into itself");
    await execute(`INSERT INTO stack_company_links (company_id, target_id, relation, method, confidence, note) VALUES (@id, @target, @relation, 'manual', 1, @note)
      ON CONFLICT (company_id) DO UPDATE SET target_id = EXCLUDED.target_id, relation = EXCLUDED.relation, method = 'manual', confidence = 1, evidence = NULL, note = EXCLUDED.note, decided_at = NOW()`,
    { id: from.id, target: target?.id ?? null, relation, note });
  }
  return { company: from, ...(await resolveCompanies()) };
}

const FORMS = "inc|incorporated|llc|ltd|limited|gmbh|corp|corporation|co|ag|sa|sas|bv|nv|pte|pty|plc|ab|oy|as|aps|srl|kk|pbc|lp|llp";
/**
 * Whether a page's text prints `name` as a legal entity. A name that carries
 * its own legal form ("Hetzner Online GmbH") only has to appear. A bare name
 * ("Zoom Video Communications") must be followed by a legal form or follow a
 * copyright mark, since a product ("Uber Freight") appears on its maker's site too.
 */
export function printsLegalName(text: string, name: string) {
  const page = ` ${plain(text.replace(/©|\(c\)|&copy;/gi, " copyright "))} `;
  const part = nameParts(name)[0] ?? name;
  const wanted = plain(part);
  if (wanted.length < 6 || !wanted.includes(" ")) return false;
  const pattern = wanted.replace(/ /g, " +");
  if (namesLegalEntity(part)) return new RegExp(` ${pattern} `).test(page);
  return new RegExp(` ${pattern} (?:${FORMS}) `).test(page) || new RegExp(` copyright (?:\\d{4} )?(?:\\d{4} )?(?:by )?${pattern} `).test(page);
}

const text = (html: string) => { const $ = load(html); $("script, style, noscript, svg").remove(); return $.root().text(); };
/** The front page of a site and the legal pages it links to, as text. */
export async function sitePages(domain: string) {
  const pages: { url: string; text: string }[] = [];
  const front = await fetchPage(`https://${domain}/`, 1_500_000).catch(() => fetchPage(`https://www.${domain}/`, 1_500_000));
  if (getDomain(new URL(front.url).hostname) !== domain) return pages;
  pages.push({ url: front.url, text: text(front.html) });
  const $ = load(front.html);
  const legal = new Set<string>();
  $("a[href]").each((_, link) => {
    try {
      const url = new URL($(link).attr("href")!, front.url);
      if (getDomain(url.hostname) === domain && /privacy|terms|legal|imprint|impressum/i.test(`${url.pathname} ${$(link).text()}`)) legal.add(`${url.origin}${url.pathname}`);
    } catch { /* not a URL */ }
  });
  for (const url of [...legal].slice(0, 3)) {
    try { const page = await fetchPage(url, 1_500_000); pages.push({ url: page.url, text: text(page.html) }); } catch (failure) { if (failure instanceof ScrapeRateLimitError) throw failure; }
  }
  return pages;
}

/** Reads one brand's website and records, for each look-alike name, whether the site prints it as the brand's legal entity. */
export async function checkBrandSite(brandId: number) {
  const { vendors, overrides, confirmed } = await loadMergeState();
  const brand = vendors.find((vendor) => vendor.id === brandId);
  const candidates = (planSiteChecks(vendors, overrides, confirmed).get(brandId) ?? []).map((id) => vendors.find((vendor) => vendor.id === id)!);
  if (!brand || !candidates.length) return { changed: false, result: { skipped: "nothing to check" } };
  const label = strict(brand.name).replace(/ /g, "");
  // A brand without a known domain is looked for at the one indexed company of its name, then where its name would be.
  // Either way the proof is its legal name printed there.
  const namesakes = brand.domain ? [] : await query<{ website: string }>("SELECT website FROM companies WHERE LOWER(name) = LOWER(@name) AND website IS NOT NULL AND website <> '' LIMIT 2", { name: displayName(brand.name) });
  const namesake = namesakes.length === 1 ? domainOf(namesakes[0].website) : null;
  const domains = brand.domain ? [brand.domain] : [...new Set([...(namesake && !PLATFORMS.test(namesake) ? [namesake] : []),
    ...["com", "io", "ai", "co", "dev", "app"].map((tld) => `${label}.${tld}`), `${label}hq.com`, `with${label}.com`, `get${label}.com`, `use${label}.com`])];
  const found = new Map<number, { domain: string; url: string }>();
  let reached: string | null = null;
  for (const domain of domains) {
    let pages: Awaited<ReturnType<typeof sitePages>> = [];
    try { pages = await sitePages(domain); } catch (failure) { if (failure instanceof ScrapeRateLimitError) throw failure; continue; }
    if (!pages.length) continue;
    reached ??= domain;
    for (const candidate of candidates) {
      const page = pages.find((item) => printsLegalName(item.text, candidate.name));
      if (page && !found.has(candidate.id)) found.set(candidate.id, { domain, url: page.url });
    }
    if (found.size) break;
  }
  for (const candidate of candidates) {
    const hit = found.get(candidate.id);
    await execute(`INSERT INTO stack_site_checks (vendor_id, brand_id, domain, found, evidence_url) VALUES (@id, @brand, @domain, @found, @url)
      ON CONFLICT (vendor_id) DO UPDATE SET brand_id = EXCLUDED.brand_id, domain = EXCLUDED.domain, found = EXCLUDED.found, evidence_url = EXCLUDED.evidence_url, checked_at = NOW()`,
    { id: candidate.id, brand: brandId, domain: hit?.domain ?? reached, found: Boolean(hit), url: hit?.url ?? null });
  }
  // A site that prints the brand's legal name is the brand's site: keep it, unless another vendor already holds that address.
  const proven = [...found.values()][0]?.domain;
  if (proven && !brand.domain) await execute("UPDATE vendors SET domain = @domain WHERE id = @id AND COALESCE(domain, '') = '' AND NOT EXISTS (SELECT 1 FROM vendors WHERE domain = @domain)", { domain: proven, id: brandId });
  return { changed: found.size > 0, result: { brand: brand.name, checked: candidates.length, confirmed: found.size, domain: proven ?? reached } };
}

/** Queues the website checks that are missing or stale: brand sites with unchecked look-alikes, and companies with a trust page. */
export async function queueIdentityChecks(perRun = 300) {
  const { vendors, overrides, confirmed } = await loadMergeState();
  const fresh = new Set((await query<{ vendor_id: string }>(`SELECT vendor_id FROM stack_site_checks WHERE checked_at > NOW() - make_interval(days => ${RECHECK_DAYS})`)).map((row) => Number(row.vendor_id)));
  let brands = 0;
  for (const [brandId, candidates] of planSiteChecks(vendors, overrides, confirmed)) {
    if (brands >= perRun || candidates.every((id) => fresh.has(id))) continue;
    await enqueue({ kind: "anchor", key: String(brandId), domain: vendors.find((vendor) => vendor.id === brandId)?.domain ?? null, priority: 2 }, { reset: true });
    brands++;
  }
  // Only what a company published itself can be someone else's: its trust page, read from its own site.
  const due = await query<{ id: number; website: string }>(`SELECT c.id, c.website FROM companies c LEFT JOIN stack_company_sites s ON s.company_id = c.id
    WHERE c.website IS NOT NULL AND c.website <> '' AND (s.company_id IS NULL OR s.checked_at < NOW() - make_interval(days => ${RECHECK_DAYS}))
      AND EXISTS (SELECT 1 FROM company_vendors cv WHERE cv.company_id = c.id AND cv.relationship_type IN ('subprocessor', 'disclosed_vendor'))
    ORDER BY (s.company_id IS NULL) DESC, s.checked_at, c.id LIMIT @limit`, { limit: perRun });
  let companies = 0;
  for (const row of due) { const domain = domainOf(row.website); if (domain) { await enqueue({ kind: "identity", key: String(row.id), domain, priority: 1 }, { reset: true }); companies++; } }
  return { brands, companies };
}

export type ReviewItem = { kind: "look_alike" | "moved_company" | "shared_domain" | "weak_merge"; subject: string; other: string | null; weight: number; evidence: string | null; accept: string; reject: string | null };

/**
 * What the rules could not decide, or decided on thin evidence, most used
 * first. Each item carries the command that settles it either way.
 *   look_alike     a name that starts with a brand's name, which the brand's site does not print as its legal entity
 *   moved_company  a company whose site lands on another domain, with no link made
 *   shared_domain  different companies indexed at one domain
 *   weak_merge     a merge made on a single page's say-so
 */
export async function reviewQueue(limit = 40): Promise<ReviewItem[]> {
  const quote = (value: string | number) => JSON.stringify(String(value));
  const [lookAlikes, moved, companies, weak] = await Promise.all([
    query<{ id: string; name: string; brand: string; brand_id: string; links: number; domain: string | null }>(`
      SELECT v.id, v.canonical_name AS name, b.canonical_name AS brand, b.id AS brand_id, s.domain,
        ((SELECT COUNT(DISTINCT cv.company_id) FROM company_vendors cv WHERE cv.vendor_id = v.id) + (SELECT COUNT(DISTINCT e.company_id) FROM stack_customer_evidence e WHERE e.vendor_id = v.id AND e.company_id IS NOT NULL))::int AS links
      FROM stack_site_checks s JOIN vendors v ON v.id = s.vendor_id JOIN vendors b ON b.id = s.brand_id
      WHERE NOT s.found AND v.stack_merged_into IS NULL AND b.stack_merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM stack_entity_links l WHERE l.vendor_id = v.id AND l.method = 'manual')
      ORDER BY links DESC, v.canonical_name LIMIT @limit`, { limit }),
    query<{ id: number; name: string; domain: string; final_url: string; final_domain: string }>(`
      SELECT c.id, c.name, s.domain, s.final_url, s.final_domain FROM stack_company_sites s JOIN companies c ON c.id = s.company_id
      WHERE s.error IS NULL AND s.final_domain IS DISTINCT FROM s.domain AND s.final_domain IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stack_company_links l WHERE l.company_id = c.id) ORDER BY c.name`),
    query<{ id: number; name: string; website: string | null }>("SELECT c.id, c.name, c.website FROM companies c WHERE c.website IS NOT NULL AND c.website <> '' AND NOT EXISTS (SELECT 1 FROM stack_company_links l WHERE l.company_id = c.id)"),
    query<{ name: string; target: string; method: string; links: number }>(`
      SELECT v.canonical_name AS name, t.canonical_name AS target, l.method, (SELECT COUNT(DISTINCT cv.company_id) FROM company_vendors cv WHERE cv.vendor_id = v.id)::int AS links
      FROM stack_entity_links l JOIN vendors v ON v.id = l.vendor_id JOIN vendors t ON t.id = l.target_id WHERE l.method IN ('same_page', 'legal_name', 'site') ORDER BY links DESC, v.canonical_name LIMIT @limit`, { limit }),
  ]);
  const byDomain = new Map<string, { id: number; name: string }[]>();
  for (const company of companies) { const domain = domainOf(company.website); if (domain && !PLATFORMS.test(domain)) byDomain.set(domain, [...(byDomain.get(domain) ?? []), company]); }
  const items: ReviewItem[] = [];
  for (const row of lookAlikes) items.push({ kind: "look_alike", subject: row.name, other: row.brand, weight: row.links, evidence: row.domain ? `not printed on ${row.domain}` : "no site found for the brand",
    accept: `merge ${quote(row.id)} ${quote(row.brand_id)}`, reject: `split ${quote(row.id)}` });
  for (const row of moved) {
    if (PLATFORMS.test(row.final_domain)) continue;
    const owners = (byDomain.get(row.final_domain) ?? []).filter((owner) => owner.id !== row.id);
    items.push({ kind: "moved_company", subject: row.name, other: owners.map((owner) => owner.name).join(", ") || null, weight: owners.length ? 2 : 1, evidence: row.final_url,
      accept: owners.length === 1 ? `merge ${quote(row.id)} ${quote(owners[0].id)} --company --relation=acquired` : `(no indexed company owns ${row.final_domain})`, reject: `split ${quote(row.id)} --company` });
  }
  for (const [domain, owners] of byDomain) {
    if (owners.length < 2) continue;
    items.push({ kind: "shared_domain", subject: owners[0].name, other: owners.slice(1).map((owner) => owner.name).join(", "), weight: owners.length, evidence: domain,
      accept: `merge ${quote(owners[1].id)} ${quote(owners[0].id)} --company`, reject: null });
  }
  for (const row of weak) items.push({ kind: "weak_merge", subject: row.name, other: row.target, weight: row.links, evidence: `merged by ${row.method}`, accept: "(already merged)", reject: `split ${quote(row.name)}` });
  return items;
}
