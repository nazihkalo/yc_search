import { setTimeout as sleep } from "node:timers/promises";
import { closeDb, initializeDatabase, queryOne } from "../lib/db";
import { getScrapeWorkerConcurrency } from "../lib/env";
import { embedCompanies } from "./embed-companies";
import { backfillFounded } from "./backfill-free-company-facts";
import { checkSiteFacts } from "./extract-site-facts";
import { checkSiteProfiles } from "./check-site-profiles";
import { scrapeCompanies } from "./scrape-companies";

// Scrapes company websites, embeds companies, reads what their homepages state and looks up
// founding years as they are queued, instead of the daily sync's fixed allowance. Run one replica, with SCRAPE_DEDICATED_WORKER=1 on the
// sync worker: neither claims rows, so two scrapers would fetch the same companies.

async function backlog() {
  return queryOne<{ scrape: number; embed: number; facts: number; profiles: number }>(`
    SELECT COUNT(*) FILTER (WHERE needs_website_scrape = 1 AND COALESCE(TRIM(website), '') != '')::int AS scrape,
           COUNT(*) FILTER (WHERE needs_embed = 1)::int AS embed,
           COUNT(*) FILTER (WHERE source_kind <> 'yc' AND site_facts_checked_at IS NULL AND website ~* '^https?://')::int AS facts,
           (SELECT COUNT(*) FROM companies c LEFT JOIN company_site_profiles p ON p.company_id = c.id
             WHERE c.source_kind <> 'yc' AND c.website ~* '^https?://' AND (p.company_id IS NULL OR p.next_check_at <= NOW()))::int AS profiles
    FROM companies`);
}

/**
 * Founding years: Wikidata first, because a year from the company's own site takes a company out of
 * the Wikidata queue. If Wikidata is failing, the site step waits for the next round.
 * A failure here is logged, never thrown, so it cannot stop scraping.
 */
async function lookUpFacts(limit: number, concurrency: number, shouldStop: () => boolean) {
  try {
    const wikidata = await backfillFounded({ wikidataOnly: true, shouldStop });
    const site = wikidata.error || shouldStop() ? null : await checkSiteFacts({ limit, concurrency, shouldStop });
    return { wikidata, site };
  } catch (error) {
    console.error(JSON.stringify({ event: "facts_failed", error: String(error) }));
    return null;
  }
}

function intArg(args: string[], name: string, fallback: number) {
  const raw = args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`--${name} must be a positive integer`);
  return value;
}

async function main() {
  const args = process.argv.slice(2);
  const known = ["--continuous", "--scrape-batch=", "--embed-batch=", "--facts-batch=", "--profile-batch=", "--idle-seconds="];
  const unknown = args.filter((arg) => !known.some((prefix) => prefix.endsWith("=") ? arg.startsWith(prefix) : arg === prefix));
  if (unknown.length) throw new Error(`Unknown arguments: ${unknown.join(", ")}`);
  const continuous = args.includes("--continuous");
  const concurrency = getScrapeWorkerConcurrency();
  const scrapeBatch = intArg(args, "scrape-batch", concurrency * 10);
  const embedBatch = intArg(args, "embed-batch", 200);
  const factsBatch = intArg(args, "facts-batch", 200);
  const profileBatch = intArg(args, "profile-batch", 200);
  const idleMs = intArg(args, "idle-seconds", 300) * 1000;
  await initializeDatabase();

  let stopping = false;
  const stop = new AbortController();
  // Railway sends SIGTERM on deploy: start nothing new and let pages in flight finish.
  // Like the vendor worker, the start command must run tsx directly under tini.
  const handleStop = () => {
    if (!stopping) console.log(JSON.stringify({ event: "scrape_worker_stopping" }));
    stopping = true; stop.abort();
  };
  process.once("SIGTERM", handleStop);
  process.once("SIGINT", handleStop);
  const shouldStop = () => stopping;
  const idle = () => sleep(idleMs, undefined, { signal: stop.signal }).catch((error) => { if (!stopping) throw error; });
  // Founding years run in their own loop: a few rate-limited sites can take many minutes to wait
  // out, and scraping and embedding must not stand still meanwhile.
  const factsLoop = async () => {
    do {
      const facts = await lookUpFacts(factsBatch, concurrency, shouldStop);
      if (facts?.wikidata.checked || facts?.site?.requested) console.log(JSON.stringify({ event: "facts_batch", wikidata: facts.wikidata, siteFacts: facts.site }));
      if (!continuous || stopping) break;
      if (!facts?.site || facts.site.modelOutage || facts.site.requested < factsBatch) await idle();
    } while (!stopping);
  };
  // Homepage facts are free and need no model, so they do not wait for the founding years either.
  const profilesLoop = async () => {
    do {
      const profiles = await checkSiteProfiles({ limit: profileBatch, concurrency, shouldStop })
        .catch((error) => { console.error(JSON.stringify({ event: "profiles_failed", error: String(error) })); return null; });
      if (profiles?.requested) console.log(JSON.stringify({ event: "profiles_batch", ...profiles }));
      if (!continuous || stopping) break;
      if (!profiles || profiles.requested < profileBatch) await idle();
    } while (!stopping);
  };
  try {
    const facts = Promise.all([factsLoop(), profilesLoop()]);
    do {
      const scrape = await scrapeCompanies({ limit: scrapeBatch, concurrency, shouldStop });
      // Embedding throws when no company could be embedded, e.g. during an API outage. Keep
      // scraping and try again next batch; the companies stay queued.
      const embed = stopping ? null : await embedCompanies({ limit: embedBatch, awaitScrape: true, shouldStop })
        .catch((error) => {
          if (!continuous) throw error;
          console.error(error);
          return null;
        });
      console.log(JSON.stringify({ event: "scrape_batch", scrape, embed, backlog: await backlog() }));
      if (!continuous || stopping) break;
      // A full batch means more is waiting; otherwise poll slowly until new companies arrive.
      if (scrape.requested < scrapeBatch && (embed?.requested ?? 0) < embedBatch) await idle();
    } while (!stopping);
    if (!stopping) await facts;
    if (stopping) console.log(JSON.stringify({ event: "scrape_worker_drained" }));
  } finally {
    process.removeListener("SIGTERM", handleStop);
    process.removeListener("SIGINT", handleStop);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
