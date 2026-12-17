import { getDomain } from "tldts";

import { execute, query, queryOne } from "../db";
import { ScrapeRateLimitError } from "../scrape-policy";
import { normalizeVendorName } from "../vendor-intelligence";
import { companyResolver } from "./extract";
import { importSource, indexedCompanies, recordSourceFailure } from "./ingest-companies";
import { crawlProviderIndex, crawlStory, promoteCustomers, resolveEvidence, storedProvider, syncProviders } from "./ingest-customers";
import { COMPANY_SOURCES } from "./portfolios";
import { probeCustomerPages } from "./probe";
import { LEGACY_CATEGORY, STACK_CATEGORIES } from "./providers";
import { claim, complete, enqueue, fail, queueStatus, renew, queueSettings, type Job, type JobResult } from "./queue";

// What the queue runs. Each kind is small and safe to repeat:
//   source    a portfolio or ranking page: new companies
//   provider  a vendor's customer page and sitemap: logos, and one story job each
//   story     one customer story: whose it is, or that it is gone
//   probe     find (or find again) where a vendor lists its customers
//   discover  vendors that trust pages keep naming but we do not crawl yet
//   maintain  re-match held evidence once the company index has grown

const DAY = 86_400;
const INTERVALS = { source: 7 * DAY, provider: 3 * DAY, maintain: 900, discover: DAY };

let resolver: { at: number; resolve: ReturnType<typeof companyResolver> } | null = null;
/** The identity matcher over the whole company index, rebuilt at most every five minutes. */
async function currentResolver(fresh = false) {
  if (fresh || !resolver || Date.now() - resolver.at > 300_000) resolver = { at: Date.now(), resolve: companyResolver(await indexedCompanies()) };
  return resolver.resolve;
}

/** Makes sure every recurring job exists. Safe to call often; existing schedules are kept. */
export async function scheduleJobs() {
  await syncProviders();
  for (const source of COMPANY_SOURCES) await enqueue({ kind: "source", key: source.id, domain: getDomain(new URL(source.url).hostname), priority: 6, intervalSeconds: INTERVALS.source });
  const providers = await query<{ vendor_id: string; customers_url: string }>("SELECT vendor_id, customers_url FROM stack_providers WHERE status = 'active' AND customers_url IS NOT NULL");
  for (const row of providers) await enqueue({ kind: "provider", key: row.vendor_id, domain: getDomain(new URL(row.customers_url).hostname), priority: 5, intervalSeconds: INTERVALS.provider });
  await enqueue({ kind: "maintain", key: "resolve", priority: 8, intervalSeconds: INTERVALS.maintain });
  await enqueue({ kind: "discover", key: "vendors", intervalSeconds: INTERVALS.discover });
}

/** Marks recurring jobs as due now, for a manual refresh. `keys` narrows it to named sources or vendors. */
export async function forceDue(kinds: string[], keys?: string[]) {
  const wanted = keys?.map((key) => key.toLowerCase());
  return execute(`UPDATE stack_jobs j SET available_at = NOW(), attempts = 0, status = 'pending'
    WHERE j.status <> 'running' AND j.kind = ANY(string_to_array(@kinds, ','))
      AND (@keys::text IS NULL OR lower(j.key) = ANY(string_to_array(@keys, ','))
        OR (j.kind = 'provider' AND EXISTS (SELECT 1 FROM stack_providers p WHERE p.vendor_id::text = j.key AND lower(p.name) = ANY(string_to_array(@keys, ',')))))`,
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

const handlers: Record<string, (job: Job) => Promise<JobResult>> = {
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
      const result = await crawlProviderIndex(provider, await currentResolver());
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
    const found = await probeCustomerPages(provider.domain, provider.name);
    const moved = Boolean(found) && (found!.customersUrl !== provider.customers_url || (found!.casePrefix ?? null) !== provider.case_prefix);
    await execute(`UPDATE stack_providers SET probed_at = NOW(), probe_result = @result::jsonb,
        customers_url = CASE WHEN @found THEN @url ELSE customers_url END, case_prefix = CASE WHEN @found THEN @prefix ELSE case_prefix END,
        status = CASE WHEN @found AND status = 'candidate' THEN 'active' ELSE status END,
        repaired_at = CASE WHEN @moved AND customers_url IS NOT NULL THEN NOW() ELSE repaired_at END, page_hash = CASE WHEN @moved THEN NULL ELSE page_hash END
      WHERE vendor_id = @id`,
    { id: provider.vendor_id, result: JSON.stringify(found ?? { found: false }), found: Boolean(found), url: found?.customersUrl ?? null, prefix: found?.casePrefix ?? null, moved });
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
      LEFT JOIN stack_providers p ON j.kind IN ('provider', 'probe') AND p.vendor_id::text = j.key
      WHERE j.kind <> 'story' AND (j.status = 'dead' OR (j.status = 'pending' AND j.attempts >= 3)) ORDER BY j.kind, name LIMIT 50`),
    queryOne(`SELECT COALESCE(EXTRACT(EPOCH FROM (NOW() - MIN(available_at)))::int, 0) AS oldest_ready_seconds FROM stack_jobs WHERE status = 'pending' AND available_at <= NOW()`),
    query("SELECT domain, rate_limited, next_allowed_at FROM stack_domains WHERE rate_limited > 0 ORDER BY rate_limited DESC LIMIT 20"),
    queryOne(`SELECT COUNT(*) FILTER (WHERE status = 'active' AND customers_url IS NOT NULL)::int AS crawled,
      COUNT(*) FILTER (WHERE customers_url IS NULL)::int AS no_customer_page, COUNT(*) FILTER (WHERE status = 'candidate')::int AS candidates,
      COUNT(*) FILTER (WHERE status = 'active' AND category IS NULL)::int AS need_category, COUNT(*) FILTER (WHERE repaired_at IS NOT NULL)::int AS repaired FROM stack_providers`),
    queryOne(`SELECT (SELECT COUNT(*)::int FROM companies) AS companies,
      (SELECT COUNT(*)::int FROM stack_customer_evidence WHERE first_seen_at > NOW() - INTERVAL '1 day') AS evidence_added_24h,
      (SELECT COUNT(*)::int FROM stack_customer_evidence WHERE first_seen_at > NOW() - INTERVAL '7 days') AS evidence_added_7d,
      (SELECT COUNT(*)::int FROM stack_customer_evidence WHERE gone_at > NOW() - INTERVAL '7 days') AS evidence_gone_7d,
      (SELECT COUNT(DISTINCT (company_id, vendor_id))::int FROM stack_edges) AS links`),
  ]);
  return { queue, lag, flow, registry, failing, rate_limited: limited };
}
