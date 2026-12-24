/**
 * Read each non-YC company's homepage once for what it states about itself: description, location,
 * founding year, social accounts and careers page. Plain HTTP, no model and no paid service.
 *
 * Facts go to company_site_profiles. A description also fills an empty one_liner (and queues an
 * embedding), and a founding year fills founded_year_estimate (source 'site_markup') once Wikidata
 * has been asked and had none. Nothing already known is overwritten.
 * The scrape worker runs this; by hand:
 *   npx tsx scripts/check-site-profiles.ts [--limit N] [--concurrency N]
 */
import { pathToFileURL } from "node:url";

import { closeDb, initializeDatabase, query } from "../lib/db";
import { fetchScrapeHtml } from "../lib/scrape-http";
import { ScrapeRateLimitError } from "../lib/scrape-policy";
import { extractSiteProfile, isSameSite, type SiteProfile } from "../lib/site-profile";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const RECHECK_MS = 180 * DAY;
/** A page this large has its tags and footer links read as far as the limit. */
const MAX_BYTES = 1_500_000;

type Company = { id: number; name: string; website: string };
type Check = { url: string; profile: SiteProfile };

export async function readSiteProfile(company: Company): Promise<Check> {
  const page = await fetchScrapeHtml(company.website, { maxBytes: MAX_BYTES, headers: { "Accept-Language": "en-US,en;q=0.8" } });
  if (!page.ok) throw new Error(`HTTP ${page.status}`);
  if (!isSameSite(company.website, page.url)) throw new Error(`Leads to another site: ${new URL(page.url).hostname}`);
  if (!page.html) throw new Error("Not an HTML page");
  return { url: page.url, profile: extractSiteProfile(page.html, page.url, company.name) };
}

/** Wait a day after the first failure and twice as long after each one, up to the normal recheck; at least as long as the site asked. */
export function retryDelayMs(failures: number, error: unknown) {
  return Math.max(error instanceof ScrapeRateLimitError ? error.retryAfterMs : 0, Math.min(RECHECK_MS, DAY * 2 ** Math.min(failures, 10)));
}

/** One statement, so the profile and the company change together. */
async function store(company: Company, { url, profile }: Check) {
  await query(`WITH saved AS (
      INSERT INTO company_site_profiles (company_id, source_url, description, location, founded_year, linkedin_url, x_url, github_url, youtube_url, careers_url, checked_at, next_check_at)
      VALUES (@id, @url, @description, @location, @foundedYear, @linkedinUrl, @xUrl, @githubUrl, @youtubeUrl, @careersUrl, NOW(), @next::timestamptz)
      ON CONFLICT (company_id) DO UPDATE SET source_url = EXCLUDED.source_url, description = EXCLUDED.description, location = EXCLUDED.location, founded_year = EXCLUDED.founded_year,
        linkedin_url = EXCLUDED.linkedin_url, x_url = EXCLUDED.x_url, github_url = EXCLUDED.github_url, youtube_url = EXCLUDED.youtube_url, careers_url = EXCLUDED.careers_url,
        checked_at = NOW(), next_check_at = EXCLUDED.next_check_at, failures = 0, error = NULL
    )
    UPDATE companies SET one_liner = @description::text, search_text = search_text || ' ' || @description::text, needs_embed = 1
    WHERE id = @id AND @description::text IS NOT NULL AND COALESCE(one_liner, '') = ''`,
  { id: company.id, url, ...profile, next: new Date(Date.now() + RECHECK_MS).toISOString() });
}

/** Use the years homepages state where nothing better is known. Wikidata is asked first, so companies it has not been asked about wait. */
async function applyFoundingYears() {
  await query(`UPDATE companies c SET founded_year_estimate = p.founded_year, founded_year_estimate_source = 'site_markup'
    FROM company_site_profiles p
    WHERE p.company_id = c.id AND p.founded_year IS NOT NULL AND c.founded_year IS NULL AND c.founded_year_estimate IS NULL AND c.founded_year_estimate_source IS NOT NULL`);
}

async function defer(company: Company, failures: number, error: unknown) {
  await query(`INSERT INTO company_site_profiles (company_id, next_check_at, failures, error) VALUES (@id, @next::timestamptz, 1, @error)
    ON CONFLICT (company_id) DO UPDATE SET next_check_at = EXCLUDED.next_check_at, failures = company_site_profiles.failures + 1, error = EXCLUDED.error`,
  { id: company.id, next: new Date(Date.now() + retryDelayMs(failures, error)).toISOString(), error: (error instanceof Error ? error.message : String(error)).slice(0, 300) });
}

/** Check the companies that are due: never-checked ones first. A site that fails waits for its own retry and never blocks the rest. */
export async function checkSiteProfiles({ limit = 100_000, concurrency = 12, shouldStop, read = readSiteProfile }:
  { limit?: number; concurrency?: number; shouldStop?: () => boolean; read?: typeof readSiteProfile } = {}) {
  const companies = await query<Company & { failures: number }>(`SELECT c.id, c.name, c.website, COALESCE(p.failures, 0)::int AS failures
    FROM companies c LEFT JOIN company_site_profiles p ON p.company_id = c.id
    WHERE c.source_kind <> 'yc' AND c.website ~* '^https?://' AND (p.company_id IS NULL OR p.next_check_at <= NOW())
    ORDER BY p.next_check_at NULLS FIRST, c.id LIMIT @limit`, { limit });
  const summary = { requested: companies.length, checked: 0, described: 0, located: 0, dated: 0, linked: 0, failed: 0 };
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < companies.length && !shouldStop?.()) {
      const company = companies[next++];
      let check: Check;
      try { check = await read(company); }
      catch (error) { summary.failed++; await defer(company, company.failures, error); continue; }
      await store(company, check);
      const { profile } = check;
      summary.checked++;
      if (profile.description) summary.described++;
      if (profile.location) summary.located++;
      if (profile.foundedYear) summary.dated++;
      if (profile.linkedinUrl) summary.linked++;
    }
  }));
  await applyFoundingYears();
  return summary;
}

async function main() {
  const arg = (name: string) => {
    const at = process.argv.indexOf(name);
    if (at < 0) return undefined;
    const value = Number(process.argv[at + 1]);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
    return value;
  };
  await initializeDatabase();
  console.log(JSON.stringify(await checkSiteProfiles({ limit: arg("--limit"), concurrency: arg("--concurrency") })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
}
