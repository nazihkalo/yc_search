import { getDomain } from "tldts";

import { execute, query, queryOne } from "../db";
import { ScrapeRateLimitError } from "../scrape-policy";
import { normalizeVendorName } from "../vendor-intelligence";
import { companyResolver } from "./extract";
import { importSource, recordSourceFailure } from "./ingest-companies";
import { crawlProviderIndex, crawlStory, promoteCustomers, resolveEvidence, storedProvider, syncProviders } from "./ingest-customers";
import { syncCompanyPosts } from "./company-posts";
import { COMPANY_SOURCES } from "./portfolios";
import { PROBE_VERSION, probeCustomerPages } from "./probe";
import { LEGACY_CATEGORY, STACK_CATEGORIES } from "./providers";
import { classifyCompanies, descriptionFromHtml } from "./sectors";
import { mergeDuplicateVendors } from "./merge";
import { checkBrandSite, checkCompanySite, indexedCompanies, queueIdentityChecks, resolveCompanies } from "./identity";
import { assignSlugs } from "./slugs";
import { crawlPricing } from "./pricing/store";
import { fetchPage } from "./crawl";
import { claim, complete, enqueue, fail, queueStatus, renew, queueSettings, type Job, type JobResult } from "./queue";

// What the queue runs. Each kind is small and safe to repeat:
//   source    a portfolio or ranking page: new companies
//   provider  a vendor's customer page and sitemap: logos, and one story job each
//   story     one customer story: whose it is, or that it is gone
//   probe     find (or find again) where a vendor lists its customers
//   discover  vendors that trust pages keep naming but we do not crawl yet
//   expand    recursion: companies in the graph become vendors to probe, and get a profile job; retries old failed probes
//   profile   read a company's homepage description, for companies that arrive without one
//   classify  assign sectors to new or newly described companies
//   merge     fold spellings of one vendor, and renamed or duplicate companies, together for counting
//   identity  follow one company's website: a site that now lands on another company was renamed or bought
//   anchor    read one brand's website for the legal names that look like it
//   maintain  re-match held evidence once the company index has grown
//   slugs     give new companies and vendors a readable page address
//   pricing   read a vendor's public prices; only scripts/pricing-worker.ts runs these, since they need a model key and a browser

const DAY = 86_400;
const INTERVALS = { source: 7 * DAY, provider: 3 * DAY, maintain: 900, slugs: 900, discover: DAY, expand: 3600, classify: 3600 };
const setting = (key: string, fallback: number) => { const value = Number(process.env[key]); return Number.isFinite(value) && value >= 0 ? value : fallback; };
// Sites that host many unrelated companies; a company there has no customer pages of its own to find.
const SHARED_HOSTS = /^(github\.io|notion\.site|webflow\.io|vercel\.app|netlify\.app|herokuapp\.com|substack\.com|linkedin\.com|google\.com|apple\.com|medium\.com|carrd\.co|framer\.website|wixsite\.com)$/;

let resolver: { at: number; resolve: ReturnType<typeof companyResolver> } | null = null;
/** The identity matcher over the whole company index, rebuilt at most every five minutes. */
async function currentResolver(fresh = false) {
  if (fresh || !resolver || Date.now() - resolver.at > 300_000) resolver = { at: Date.now(), resolve: companyResolver(await indexedCompanies()) };
  return resolver.resolve;
}

/** What stack-worker takes unless told otherwise. */
export const defaultKinds = () => Object.keys(handlers).filter((kind) => kind !== "pricing");

/** Makes sure every recurring job exists. Safe to call often; existing schedules are kept. */
export async function scheduleJobs() {
  await syncCompanyPosts(await syncProviders(), await currentResolver());
  for (const source of COMPANY_SOURCES) await enqueue({ kind: "source", key: source.id, domain: getDomain(new URL(source.url).hostname), priority: 6, intervalSeconds: INTERVALS.source });
  const providers = await query<{ vendor_id: string; customers_url: string }>("SELECT vendor_id, customers_url FROM stack_providers WHERE status = 'active' AND customers_url IS NOT NULL");
  for (const row of providers) await enqueue({ kind: "provider", key: row.vendor_id, domain: getDomain(new URL(row.customers_url).hostname), priority: 5, intervalSeconds: INTERVALS.provider });
  await enqueue({ kind: "maintain", key: "resolve", priority: 8, intervalSeconds: INTERVALS.maintain });
  await enqueue({ kind: "discover", key: "vendors", intervalSeconds: INTERVALS.discover });
  await enqueue({ kind: "expand", key: "graph", priority: 4, intervalSeconds: INTERVALS.expand });
  await enqueue({ kind: "classify", key: "sectors", priority: 7, intervalSeconds: INTERVALS.classify });
  await enqueue({ kind: "merge", key: "vendors", priority: 7, intervalSeconds: INTERVALS.classify });
  await enqueue({ kind: "slugs", key: "pages", priority: 7, intervalSeconds: INTERVALS.slugs });
}

/** Marks recurring jobs as due now, for a manual refresh. `keys` narrows it to named sources or vendors. */
export async function forceDue(kinds: string[], keys?: string[]) {
  const wanted = keys?.map((key) => key.toLowerCase());
  return execute(`UPDATE stack_jobs j SET available_at = NOW(), attempts = 0, status = 'pending'
    WHERE j.status <> 'running' AND j.kind = ANY(string_to_array(@kinds, ','))
      AND (@keys::text IS NULL OR lower(j.key) = ANY(string_to_array(@keys, ','))
        OR (j.kind IN ('provider', 'pricing') AND EXISTS (SELECT 1 FROM stack_providers p WHERE p.vendor_id::text = j.key AND lower(p.name) = ANY(string_to_array(@keys, ',')))))`,
  { kinds: kinds.join(","), keys: wanted?.join(",") ?? null });
}

const watermark = async () => (await queryOne<{ mark: string }>(`SELECT (SELECT COUNT(*) FROM companies) || ':' || (SELECT COUNT(*) FROM stack_customer_evidence)
  || ':' || (SELECT COALESCE(MAX(detail_checked_at), 'epoch') FROM stack_customer_evidence) AS mark`))!.mark;

/** Adds a vendor to the registry and queues a probe for its customer page. */
export async function addVendor(input: { name: string; domain: string; category: string | null; origin: string; vendorId?: number; customersUrl?: string; casePrefix?: string }) {
  if (input.category && !STACK_CATEGORIES.some((category) => category.id === input.category)) throw new Error(`Unknown category ${input.category}`);
  const domain = getDomain(input.domain);
  if (!domain) throw new Error(`Not a domain: ${input.domain}`);
  const normalized = normalizeVendorName(input.name);
  const vendor = input.vendorId ? { id: String(input.vendorId) }
    : await queryOne<{ id: string }>("SELECT id FROM vendors WHERE domain = @domain OR normalized_name = @normalized ORDER BY (domain = @domain) DESC LIMIT 1", { domain, normalized })
    ?? await queryOne<{ id: string }>("INSERT INTO vendors (canonical_name, normalized_name, domain, category) VALUES (@name, @normalized, @domain, 'other') RETURNING id", { name: input.name, normalized, domain });
  const id = Number(vendor!.id);
  const known = Boolean(input.customersUrl);
  await execute(`INSERT INTO stack_providers (vendor_id, name, domain, category, customers_url, case_prefix, origin, status)
    VALUES (@id, @name, @domain, @category, @url, @prefix, @origin, @status)
    ON CONFLICT (vendor_id) DO UPDATE SET category = COALESCE(EXCLUDED.category, stack_providers.category),
      customers_url = COALESCE(EXCLUDED.customers_url, stack_providers.customers_url), case_prefix = COALESCE(EXCLUDED.case_prefix, stack_providers.case_prefix),
      status = CASE WHEN EXCLUDED.customers_url IS NOT NULL THEN 'active' ELSE stack_providers.status END`,
  { id, name: input.name, domain, category: input.category, url: input.customersUrl ?? null, prefix: input.casePrefix ?? null, origin: input.origin, status: known ? "active" : "candidate" });
  if (input.category) await execute("UPDATE vendors SET stack_category = @category WHERE id = @id", { category: input.category, id });
  if (known) await enqueue({ kind: "provider", key: String(id), domain: getDomain(new URL(input.customersUrl!).hostname), priority: 5, intervalSeconds: INTERVALS.provider }, { reset: true });
  else await enqueue({ kind: "probe", key: String(id), domain, priority: 3 }, { reset: true });
  return id;
}

/** Vendors that several companies disclose on their trust pages but that we do not crawl yet. */
export async function discoverVendors(minimumCompanies = 3, limit = 50) {
  const rows = await query<{ id: string; name: string; domain: string; category: string; companies: number }>(`
    SELECT v.id, v.canonical_name AS name, v.domain, v.category, COUNT(DISTINCT cv.company_id)::int AS companies
    FROM vendors v JOIN company_vendors cv ON cv.vendor_id = v.id
    WHERE cv.relationship_type IN ('subprocessor', 'disclosed_vendor') AND v.domain IS NOT NULL AND v.domain <> ''
      AND NOT EXISTS (SELECT 1 FROM stack_providers p WHERE p.vendor_id = v.id OR p.domain = v.domain)
    GROUP BY v.id HAVING COUNT(DISTINCT cv.company_id) >= @minimum ORDER BY companies DESC, v.id LIMIT @limit`, { minimum: minimumCompanies, limit });
  let added = 0;
  for (const row of rows) {
    if (getDomain(row.domain) !== row.domain) continue;
    await addVendor({ name: row.name, domain: row.domain, category: LEGACY_CATEGORY[row.category] ?? null, origin: "trust_pages", vendorId: Number(row.id) });
    added++;
  }
  return added;
}

/**
 * The recursive step. Every company with a known stack is a potential vendor:
 * the busiest ones not yet in the registry are queued for a probe of their own
 * customer pages. What those pages name becomes new evidence and, once two
 * vendors agree, new companies, which are picked up here on a later run.
 * Their trust pages are read by the existing vendor worker, which takes every
 * company added to the index.
 */
export async function expandGraph(perRun = setting("STACK_EXPAND_PER_RUN", 100)) {
  const rows = await query<{ id: number; name: string; website: string; tools: number }>(`
    SELECT c.id, c.name, c.website, COUNT(DISTINCT e.vendor_id)::int AS tools FROM companies c JOIN stack_edges e ON e.company_id = c.id
    WHERE c.website IS NOT NULL GROUP BY c.id ORDER BY tools DESC, c.id`);
  const taken = new Set((await query<{ domain: string }>("SELECT domain FROM stack_providers")).map((row) => row.domain));
  let queued = 0;
  for (const row of rows) {
    if (queued >= perRun) break;
    let domain: string | null = null;
    try { domain = getDomain(new URL(/^https?:/.test(row.website) ? row.website : `https://${row.website}`).hostname); } catch { /* unusable website */ }
    if (!domain || taken.has(domain) || SHARED_HOSTS.test(domain)) continue;
    taken.add(domain);
    // Reuse a vendor row only when it is plainly the same company: same domain, or same name with no domain yet.
    const vendor = await queryOne<{ id: string; domain: string | null }>("SELECT id, domain FROM vendors WHERE domain = @domain OR normalized_name = @name ORDER BY (domain = @domain) DESC NULLS LAST LIMIT 1", { domain, name: normalizeVendorName(row.name) });
    if (vendor?.domain && vendor.domain !== domain) continue;
    if (vendor && !vendor.domain) await execute("UPDATE vendors SET domain = @domain WHERE id = @id AND NOT EXISTS (SELECT 1 FROM vendors WHERE domain = @domain)", { domain, id: Number(vendor.id) });
    try { await addVendor({ name: row.name, domain, category: null, origin: "recursive", vendorId: vendor ? Number(vendor.id) : undefined }); queued++; } catch { /* a name or domain clash: leave it out */ }
  }
  // Companies that arrived as a bare name and website need a description before they can be given a sector.
  const bare = await query<{ id: number; website: string }>(`SELECT c.id, c.website FROM companies c LEFT JOIN stack_company_profiles p ON p.company_id = c.id
    WHERE c.website IS NOT NULL AND COALESCE(c.one_liner, '') = '' AND p.fetched_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM stack_jobs j WHERE j.kind = 'profile' AND j.key = c.id::text) ORDER BY c.id LIMIT @limit`, { limit: setting("STACK_PROFILES_PER_RUN", 500) });
  let profiles = 0;
  for (const row of bare) {
    try { await enqueue({ kind: "profile", key: String(row.id), domain: getDomain(new URL(/^https?:/.test(row.website) ? row.website : `https://${row.website}`).hostname), priority: 1 }); profiles++; } catch { /* unusable website */ }
  }
  return { vendorsQueued: queued, profilesQueued: profiles };
}

/**
 * Looks again for vendors whose customer page was never found: a site may have
 * added one, and the search itself improves. Each is retried after 30 days, or
 * at once when it was last searched by an older version, or before it had a
 * category (which lets the search read its homepage). A few per run, tools first.
 */
export async function retryProbes(perRun = setting("STACK_REPROBE_PER_RUN", 100)) {
  const rows = await query<{ vendor_id: string; domain: string; category: string | null }>(`
    SELECT p.vendor_id, p.domain, p.category FROM stack_providers p
    WHERE p.customers_url IS NULL AND p.status IN ('active', 'candidate')
      AND (p.probed_at IS NULL OR p.probed_at < NOW() - make_interval(days => 30) OR COALESCE((p.probe_result->>'version')::int, 1) < @version
        OR (p.category IS NOT NULL AND p.probe_result->>'homepage' IS DISTINCT FROM 'true'))
      AND NOT EXISTS (SELECT 1 FROM stack_jobs j WHERE j.kind = 'probe' AND j.key = p.vendor_id::text AND j.status IN ('pending', 'running'))
    ORDER BY (p.category IS NULL), p.probed_at NULLS FIRST, p.vendor_id LIMIT @limit`, { version: PROBE_VERSION, limit: perRun });
  for (const row of rows) await enqueue({ kind: "probe", key: row.vendor_id, domain: row.domain, priority: row.category ? 3 : 0 }, { reset: true });
  return rows.length;
}

const handlers: Record<string, (job: Job) => Promise<JobResult>> = {
  async expand() {
    const result = { ...await expandGraph(), probesRetried: await retryProbes() };
    return { changed: result.vendorsQueued + result.profilesQueued + result.probesRetried > 0, result };
  },
  async profile(job) {
    const company = await queryOne<{ website: string | null }>("SELECT website FROM companies WHERE id = @id", { id: Number(job.key) });
    if (!company?.website) return { changed: false, result: { skipped: "no website" } };
    const { html } = await fetchPage(/^https?:/.test(company.website) ? company.website : `https://${company.website}`, 600_000);
    const description = descriptionFromHtml(html);
    await execute(`INSERT INTO stack_company_profiles (company_id, description, fetched_at) VALUES (@id, @description, NOW())
      ON CONFLICT (company_id) DO UPDATE SET description = EXCLUDED.description, fetched_at = NOW()`, { id: Number(job.key), description });
    return { changed: Boolean(description), result: { described: Boolean(description) } };
  },
  async merge() {
    const result = await mergeDuplicateVendors();
    const companies = await resolveCompanies();
    const queued = await queueIdentityChecks(setting("STACK_IDENTITY_PER_RUN", 300));
    return { changed: result.changed + result.renamed + companies.changed > 0, result: { ...result, companies, queued } };
  },
  async identity(job) {
    return checkCompanySite(Number(job.key));
  },
  async anchor(job) {
    return checkBrandSite(Number(job.key));
  },
  pricing: crawlPricing,
  async slugs() {
    const result = await assignSlugs();
    return { changed: result.company + result.vendor > 0, result };
  },
  async classify() {
    const result = await classifyCompanies();
    return { changed: result.classified > 0 || result.toolSectors !== 0, result };
  },
  async source(job) {
    const source = COMPANY_SOURCES.find((item) => item.id === job.key);
    if (!source) return { changed: false, result: { skipped: "source removed" } };
    try {
      const result = await importSource(source);
      // New companies may own evidence that had nobody to attach to.
      if (result.inserted) await enqueue({ kind: "maintain", key: "resolve", priority: 8, intervalSeconds: INTERVALS.maintain }, { reset: true });
      return { changed: result.inserted > 0, result };
    } catch (error) { await recordSourceFailure(source, error instanceof Error ? error.message : String(error)); throw error; }
  },
  async provider(job) {
    const provider = await storedProvider(Number(job.key));
    if (!provider || provider.status !== "active" || !provider.customers_url) return { changed: false, result: { skipped: "not active" } };
    const record = (status: string, stories: number, logos: number, error: string | null) => execute(`
      INSERT INTO stack_provider_runs (vendor_id, status, case_studies, logos, last_error, checked_at, next_check_at) VALUES (@id, @status, @stories, @logos, @error, NOW(), NOW())
      ON CONFLICT (vendor_id) DO UPDATE SET status = EXCLUDED.status, last_error = EXCLUDED.last_error, checked_at = NOW(),
        case_studies = CASE WHEN EXCLUDED.status = 'ok' THEN EXCLUDED.case_studies ELSE stack_provider_runs.case_studies END,
        logos = CASE WHEN EXCLUDED.status = 'ok' THEN EXCLUDED.logos ELSE stack_provider_runs.logos END`,
    { id: provider.vendor_id, status, stories, logos, error });
    try {
      const result = await crawlProviderIndex(provider, await currentResolver(), provider.origin === "seed" || provider.origin === "manual" ? Infinity : setting("STACK_MAX_STORIES", 200));
      await record("ok", result.stories, result.logos, null);
      return { changed: result.changed, result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await record("retry", 0, 0, message.slice(0, 300));
      // Three failures in a row usually mean the page moved: look for it again.
      if (job.attempts === 3 && !(error instanceof ScrapeRateLimitError)) await enqueue({ kind: "probe", key: job.key, domain: provider.domain, priority: 3 }, { reset: true });
      throw error;
    }
  },
  async story(job) {
    const payload = job.payload as { vendorId: number; slug: string; name: string | null };
    return crawlStory(job.key, payload, await currentResolver());
  },
  async probe(job) {
    const provider = await storedProvider(Number(job.key));
    if (!provider) return { changed: false, result: { skipped: "vendor removed" } };
    const found = await probeCustomerPages(provider.domain, provider.name, { homepage: Boolean(provider.category) });
    const moved = Boolean(found) && (found!.customersUrl !== provider.customers_url || (found!.casePrefix ?? null) !== provider.case_prefix);
    await execute(`UPDATE stack_providers SET probed_at = NOW(), probe_result = @result::jsonb,
        customers_url = CASE WHEN @found THEN @url ELSE customers_url END, case_prefix = CASE WHEN @found THEN @prefix ELSE case_prefix END,
        status = CASE WHEN @found AND status = 'candidate' THEN 'active' ELSE status END,
        repaired_at = CASE WHEN @moved AND customers_url IS NOT NULL THEN NOW() ELSE repaired_at END, page_hash = CASE WHEN @moved THEN NULL ELSE page_hash END
      WHERE vendor_id = @id`,
    { id: provider.vendor_id, result: JSON.stringify({ ...(found ?? { found: false }), version: PROBE_VERSION, homepage: Boolean(provider.category) }), found: Boolean(found), url: found?.customersUrl ?? null, prefix: found?.casePrefix ?? null, moved });
    if (found) await enqueue({ kind: "provider", key: job.key, domain: getDomain(new URL(found.customersUrl).hostname), priority: 5, intervalSeconds: INTERVALS.provider }, { reset: moved || provider.status === "candidate" });
    return { changed: moved, result: found ?? { found: false } };
  },
  async discover() {
    const added = await discoverVendors();
    return { changed: added > 0, result: { added } };
  },
  async maintain(job) {
    const before = await watermark();
    if (job.last_result?.watermark === before) return { changed: false, result: { watermark: before } };
    const first = await resolveEvidence();
    const promotion = await promoteCustomers();
    const second = promotion.promoted ? await resolveEvidence() : { changed: 0 };
    await currentResolver(true);
    return { changed: first.changed + second.changed + promotion.promoted > 0, result: { watermark: await watermark(), relinked: first.changed + second.changed, promoted: promotion.promoted } };
  },
};

/** Runs one claimed job to completion, keeping its lease alive while it works. */
export async function runJob(job: Job) {
  const handler = handlers[job.kind];
  const heartbeat = setInterval(() => { renew(job).catch(() => undefined); }, queueSettings().leaseSeconds * 1000 / 3);
  const started = Date.now();
  try {
    if (!handler) throw new Error(`No handler for ${job.kind}`);
    const outcome = await handler(job);
    await complete(job, outcome);
    return { ok: true, kind: job.kind, key: job.key, ms: Date.now() - started, changed: outcome.changed !== false, ...outcome.result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await fail(job, message, error instanceof ScrapeRateLimitError ? Math.ceil(error.retryAfterMs / 1000) : 0);
    return { ok: false, kind: job.kind, key: job.key, ms: Date.now() - started, error: message.slice(0, 200) };
  } finally { clearInterval(heartbeat); }
}

export { claim };

/** What an operator needs to see: is the crawl keeping up, and what is broken. */
export async function crawlHealth() {
  const [queue, failing, lag, limited, registry, flow] = await Promise.all([
    queueStatus(),
    query(`SELECT j.kind, COALESCE(p.name, j.key) AS name, j.attempts, j.last_error FROM stack_jobs j
      LEFT JOIN stack_providers p ON j.kind IN ('provider', 'probe', 'pricing') AND p.vendor_id::text = j.key
      WHERE j.kind <> 'story' AND (j.status = 'dead' OR (j.status = 'pending' AND j.attempts >= 3)) ORDER BY j.kind, name LIMIT 50`),
    queryOne(`SELECT COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(available_at)))::int, 0) AS oldest_ready_seconds FROM stack_jobs WHERE status = 'pending' AND available_at <= NOW()`),
    query("SELECT domain, rate_limited, next_allowed_at FROM stack_domains WHERE rate_limited > 0 ORDER BY rate_limited DESC LIMIT 20"),
    queryOne(`SELECT COUNT(*) FILTER (WHERE status = 'active' AND customers_url IS NOT NULL)::int AS crawled,
      COUNT(*) FILTER (WHERE customers_url IS NULL)::int AS no_customer_page, COUNT(*) FILTER (WHERE status = 'candidate')::int AS candidates,
      COUNT(*) FILTER (WHERE status = 'active' AND category IS NULL)::int AS need_category, COUNT(*) FILTER (WHERE repaired_at IS NOT NULL)::int AS repaired, COUNT(*) FILTER (WHERE origin = 'recursive')::int AS from_recursion,
      COUNT(*) FILTER (WHERE origin = 'recursive' AND customers_url IS NOT NULL)::int AS recursion_with_customers FROM stack_providers`),
    queryOne(`SELECT (SELECT COUNT(*)::int FROM companies) AS companies,
      (SELECT COUNT(*)::int FROM stack_customer_evidence WHERE first_seen_at > NOW() - INTERVAL '1 day') AS evidence_added_24h,
      (SELECT COUNT(*)::int FROM stack_customer_evidence WHERE first_seen_at > NOW() - INTERVAL '7 days') AS evidence_added_7d,
      (SELECT COUNT(*)::int FROM stack_customer_evidence WHERE gone_at > NOW() - INTERVAL '7 days') AS evidence_gone_7d,
      (SELECT COUNT(DISTINCT (company_id, vendor_id))::int FROM stack_edges) AS links`),
  ]);
  return { queue, lag, flow, registry, failing, rate_limited: limited };
}
