// Backfill facts from free public sources:
//   --founded       founded_year_estimate from Wikidata inception, else from domain age
//                   (first Wayback capture and RDAP registration) when the two agree.
//                   Add --wikidata-only for the fast pass: misses are marked "none_wikidata" and a later
//                   --founded run (without the flag) checks only their domain age.
// Usage: npx tsx scripts/backfill-free-company-facts.ts --founded [--wikidata-only] [--limit N] [--concurrency N]
// Resumable: rows already checked are skipped.
import { pathToFileURL } from "node:url";

import { companyDomain } from "../lib/company-discovery/extract";
import { closeDb, execute, initializeDatabase, query } from "../lib/db";
import { retryAfterMs } from "../lib/scrape-policy";

const BOT_UA = "yc-search-backfill/1.0 (company research; contact via repository owner)";
const THIS_YEAR = new Date().getUTCFullYear();
// Domain dates before this mostly belong to a previous owner of the domain.
const MIN_DOMAIN_YEAR = 2010;

export type FoundedEvidence = { wikidata: number | null; wayback: number | null; registered: number | null };

/** Wikidata wins; domain age counts only when the first capture and registration agree within a year. */
export function estimateFounded(e: FoundedEvidence): { year: number; source: string } | null {
  if (e.wikidata && e.wikidata >= 1900 && e.wikidata <= THIS_YEAR) return { year: e.wikidata, source: "wikidata" };
  const { wayback, registered } = e;
  if (!wayback || !registered) return null;
  if (wayback < MIN_DOMAIN_YEAR || registered < MIN_DOMAIN_YEAR) return null;
  if (Math.abs(wayback - registered) > 1) return null;
  return { year: Math.max(wayback, registered), source: "domain_age" };
}

/** SPARQL that maps each domain's homepage URL variants to its earliest Wikidata inception year. */
export function wikidataQuery(domains: string[]) {
  const values = domains.flatMap((d) => ["http://", "https://", "http://www.", "https://www."]
    .flatMap((prefix) => [`<${prefix}${d}>`, `<${prefix}${d}/>`])).join(" ");
  return `SELECT ?site (MIN(?inc) AS ?inception) WHERE { VALUES ?site { ${values} } ?item wdt:P856 ?site; wdt:P571 ?inc. } GROUP BY ?site`;
}

const MAX_RETRY_WAIT_MS = 5 * 60_000;

/** Retries 429s, 5xx and network errors, waiting as long as Retry-After asks. Null once the attempts run out. */
export async function fetchWithRetry(url: string, init: RequestInit & { timeoutMs?: number } = {}, attempts = 4,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<Response | null> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const last = attempt === attempts - 1;
    try {
      const res = await fetch(url, { ...init, redirect: "follow", signal: AbortSignal.timeout(init.timeoutMs ?? 30_000) });
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel();
        const asked = retryAfterMs(res.headers.get("retry-after"));
        if (last || asked > MAX_RETRY_WAIT_MS) return null;
        await wait(Math.max(asked, 2000 * 2 ** attempt));
        continue;
      }
      return res;
    } catch {
      if (last) return null;
      await wait(1000 * 2 ** attempt);
    }
  }
  return null;
}

// Both lookups throw when the service keeps refusing, so the company stays queued instead of being marked "none".
async function waybackFirstYear(domain: string) {
  const res = await fetchWithRetry(`https://web.archive.org/cdx/search/cdx?url=${domain}&limit=1&fl=timestamp`, { headers: { "user-agent": BOT_UA } });
  if (!res) throw new Error("Wayback Machine unavailable or rate limited");
  if (!res.ok) return null;
  const year = Number((await res.text()).trim().slice(0, 4));
  return year >= 1990 ? year : null;
}

async function registrationYear(domain: string) {
  const res = await fetchWithRetry(`https://rdap.org/domain/${domain}`, { headers: { "user-agent": BOT_UA, accept: "application/rdap+json" } }, 3);
  if (!res) throw new Error("RDAP unavailable or rate limited");
  if (!res.ok) return null;
  const body = await res.json().catch(() => null) as { events?: Array<{ eventAction: string; eventDate: string }> } | null;
  const event = body?.events?.find((e) => e.eventAction === "registration");
  return event ? Number(event.eventDate.slice(0, 4)) : null;
}

async function wikidataYears(domains: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const res = await fetchWithRetry("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: { "user-agent": BOT_UA, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ query: wikidataQuery(domains) }).toString(),
    timeoutMs: 60_000,
  });
  if (!res?.ok) throw new Error(`Wikidata query failed: ${res?.status ?? "network"}`);
  const body = await res.json() as { results: { bindings: Array<{ site: { value: string }; inception: { value: string } }> } };
  for (const b of body.results.bindings) {
    const domain = companyDomain(b.site.value);
    const year = Number(b.inception.value.slice(0, 4));
    if (domain && year && (!out.has(domain) || year < out.get(domain)!)) out.set(domain, year);
  }
  return out;
}

async function pool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

type Target = { id: number; website: string; domain: string };

async function targets(where: string, limit: number): Promise<Target[]> {
  const rows = await query<{ id: number; website: string }>(
    `SELECT id, website FROM companies WHERE COALESCE(website, '') <> '' AND ${where} ORDER BY id LIMIT @limit`, { limit });
  return rows.flatMap((r) => {
    const domain = companyDomain(/^https?:\/\//i.test(r.website) ? r.website : `https://${r.website}`);
    return domain ? [{ id: r.id, website: r.website, domain }] : [];
  });
}

export async function backfillFounded({ limit = 100_000, concurrency = 8, wikidataOnly = false, shouldStop }:
  { limit?: number; concurrency?: number; wikidataOnly?: boolean; shouldStop?: () => boolean } = {}) {
  const pending = wikidataOnly
    ? "founded_year_estimate_source IS NULL"
    : "(founded_year_estimate_source IS NULL OR founded_year_estimate_source = 'none_wikidata')";
  const rows = await targets(`founded_year IS NULL AND ${pending}`, limit);
  const counts = { wikidata: 0, domain_age: 0, none: 0, none_wikidata: 0, error: 0 };
  const batches = Array.from({ length: Math.ceil(rows.length / 100) }, (_, i) => rows.slice(i * 100, (i + 1) * 100));
  let failedBatches = 0, done = 0;
  // Wikidata allows five queries at a time per address. Domain age is slow, so it takes one batch at a time.
  await pool(batches, wikidataOnly ? 3 : 1, async (batch) => {
    if (failedBatches >= 3 || shouldStop?.()) return;
    let wiki: Map<string, number>;
    try { wiki = await wikidataYears([...new Set(batch.map((r) => r.domain))]); failedBatches = 0; }
    catch (error) { // left unmarked, retried next run
      console.warn(String(error)); counts.error += batch.length;
      if (++failedBatches === 3) console.warn("Wikidata keeps failing; stopping this run");
      return;
    }
    if (wikidataOnly) {
      try {
        const years = batch.map((row) => estimateFounded({ wikidata: wiki.get(row.domain) ?? null, wayback: null, registered: null })?.year ?? null);
        await execute(`UPDATE companies c SET founded_year_estimate = u.year,
            founded_year_estimate_source = CASE WHEN u.year IS NULL THEN 'none_wikidata' ELSE 'wikidata' END
          FROM jsonb_to_recordset(@updates::jsonb) AS u(id int, year int)
          WHERE c.id = u.id AND c.founded_year_estimate_source IS NULL`,
          { updates: JSON.stringify(batch.map((row, i) => ({ id: row.id, year: years[i] }))) });
        for (const year of years) counts[year ? "wikidata" : "none_wikidata"]++;
      } catch (error) { counts.error += batch.length; console.warn(String(error)); } // left unmarked, retried next run
    } else await pool(batch, concurrency, async (row) => {
      try {
        const evidence: FoundedEvidence = { wikidata: wiki.get(row.domain) ?? null, wayback: null, registered: null };
        if (!evidence.wikidata) {
          [evidence.wayback, evidence.registered] = await Promise.all([waybackFirstYear(row.domain), registrationYear(row.domain)]);
        }
        const estimate = estimateFounded(evidence);
        const source = (estimate?.source ?? "none") as "wikidata" | "domain_age" | "none";
        counts[source]++;
        await execute(`UPDATE companies SET founded_year_estimate = @year, founded_year_estimate_source = @source WHERE id = @id`,
          { id: row.id, year: estimate?.year ?? null, source });
      } catch (error) {
        counts.error++; // left unmarked, retried next run
        if (counts.error <= 5) console.warn(`${row.domain}: ${String(error)}`);
      }
    });
    console.log(`founded ${done += batch.length}/${rows.length} ${JSON.stringify(counts)}`);
  });
  return { checked: rows.length, ...counts };
}

async function main() {
  const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : undefined; };
  const options = { limit: arg("--limit"), concurrency: arg("--concurrency"), wikidataOnly: process.argv.includes("--wikidata-only") || undefined };
  const clean = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  await initializeDatabase();
  if (process.argv.includes("--founded")) console.log(JSON.stringify(await backfillFounded(clean)));
  else throw new Error("Pass --founded; descriptions moved to scripts/check-site-profiles.ts");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
}
