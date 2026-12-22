import { advisoryUnlock, execute, initializeDatabase, query, queryOne, tryAdvisoryLock, withConnection } from "./db";
import {
  getSyncEmbedLimit,
  getSyncFounderBackgroundLimit,
  getSyncFounderBackgroundMaxDollars,
  getSyncRunTimeoutMs,
  getSyncScrapeLimit,
} from "./env";
import { crawlFounderSites, type FounderSiteCrawlSummary } from "../scripts/crawl-founder-sites";
import { embedCompanies, type EmbedSummary } from "../scripts/embed-companies";
import { enrichCompanyVendors, type VendorEnrichmentSummary } from "../scripts/enrich-company-vendors";
import { enrichFoundersExa, type ExaEnrichSummary } from "../scripts/enrich-founders-exa";
import { enrichFoundersGithub, type GithubEnrichSummary } from "../scripts/enrich-founders-github";
import { extractFounderBackgrounds, type FounderExtractionSummary } from "../scripts/extract-founder-backgrounds";
import { extractFounders, type ExtractFoundersSummary } from "../scripts/extract-founders";
import { scrapeCompanies, type ScrapeSummary } from "../scripts/scrape-companies";
import { scrapeYcCompanyPages, type YcProfileScrapeSummary } from "../scripts/scrape-yc-company-pages";
import { syncForbesAi50Companies, type SyncForbesAi50Summary } from "../scripts/sync-forbes-ai50";
import { syncYcCompanies, type SyncYcSummary } from "../scripts/sync-yc";
import { getVendorQueueStatus } from "./vendor-jobs";

const SYNC_LOCK_KEY = "yc_search_incremental_sync";

type SyncRunRow = {
  id: number;
  trigger: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  yc_total: number | null;
  yc_inserted: number | null;
  yc_updated: number | null;
  yc_unchanged: number | null;
  scrape_requested: number | null;
  scrape_success: number | null;
  scrape_failed: number | null;
  scrape_changed: number | null;
  scrape_unchanged: number | null;
  website_scrape_requested: number | null;
  website_scrape_success: number | null;
  website_scrape_failed: number | null;
  website_scrape_changed: number | null;
  website_scrape_unchanged: number | null;
  yc_profile_scrape_requested: number | null;
  yc_profile_scrape_success: number | null;
  yc_profile_scrape_failed: number | null;
  yc_profile_scrape_changed: number | null;
  yc_profile_scrape_unchanged: number | null;
  forbes_ai50_total: number | null;
  forbes_ai50_inserted: number | null;
  forbes_ai50_updated: number | null;
  forbes_ai50_unchanged: number | null;
  vendor_enrichment_requested: number | null;
  vendor_enrichment_success: number | null;
  vendor_enrichment_failed: number | null;
  vendor_relationships_upserted: number | null;
  embed_requested: number | null;
  embed_success: number | null;
  embed_skipped: number | null;
  founders_extracted: number | null;
  founders_upserted: number | null;
  github_enriched: number | null;
  github_failed: number | null;
  founder_sites_crawled: number | null;
  founder_sites_failed: number | null;
  exa_founders_queried: number | null;
  exa_mentions_added: number | null;
  error: string | null;
};

function combineScrapeSummaries(website: ScrapeSummary, ycProfile: YcProfileScrapeSummary): ScrapeSummary {
  return {
    requested: website.requested + ycProfile.requested,
    successCount: website.successCount + ycProfile.successCount,
    failureCount: website.failureCount + ycProfile.failureCount,
    changedContentCount: website.changedContentCount + ycProfile.changedContentCount,
    unchangedContentCount: website.unchangedContentCount + ycProfile.unchangedContentCount,
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutHandle: NodeJS.Timeout | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error(`${label} exceeded timeout of ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

export type SyncRunSummary =
  | {
      ok: true;
      status: "success";
      runId: number;
      trigger: string;
      startedAt: string;
      finishedAt: string;
      scrapeLimit: number;
      embedLimit: number;
      yc: SyncYcSummary;
      scrape: ScrapeSummary;
      websiteScrape: ScrapeSummary;
      ycProfileScrape: YcProfileScrapeSummary;
      forbesAi50: SyncForbesAi50Summary;
      vendors: VendorEnrichmentSummary;
      embed: EmbedSummary;
      founders: ExtractFoundersSummary;
      github: GithubEnrichSummary;
      founderSites: FounderSiteCrawlSummary;
      exa: ExaEnrichSummary;
      founderBackgrounds: FounderExtractionSummary | null;
    }
  | {
      ok: false;
      status: "skipped";
      reason: "already_running";
      runningRunId: number | null;
      scrapeLimit: number;
      embedLimit: number;
    };

export async function runIncrementalSync(options?: {
  trigger?: string;
  scrapeLimit?: number;
  embedLimit?: number;
}): Promise<SyncRunSummary> {
  await initializeDatabase();

  const trigger = options?.trigger ?? "manual";
  const scrapeLimit = options?.scrapeLimit ?? getSyncScrapeLimit();
  const embedLimit = options?.embedLimit ?? getSyncEmbedLimit();
  const runTimeoutMs = getSyncRunTimeoutMs();

  return withConnection(async (client) => {
    const locked = await tryAdvisoryLock(SYNC_LOCK_KEY, client);
    if (!locked) {
      const running = await queryOne<{ id: number }>(
        `
          SELECT id
          FROM sync_runs
          WHERE status = 'running'
          ORDER BY started_at DESC
          LIMIT 1
        `,
      );
      return {
        ok: false,
        status: "skipped",
        reason: "already_running",
        runningRunId: running?.id ?? null,
        scrapeLimit,
        embedLimit,
      };
    }

    try {
      const inserted = await queryOne<{ id: number; started_at: string }>(
        `
          INSERT INTO sync_runs (trigger, status, started_at)
          VALUES (@trigger, 'running', NOW())
          RETURNING id, started_at
        `,
        { trigger },
      );

      if (!inserted) {
        throw new Error("Failed to create sync run record.");
      }

      try {
        const { yc, forbesAi50, websiteScrape, ycProfileScrape, scrape, embed, founders, github, founderSites, exa, founderBackgrounds, vendors } = await withTimeout(
          (async () => {
            const ycResult = await syncYcCompanies();
            const forbesAi50Result = await syncForbesAi50Companies();
            // With SCRAPE_DEDICATED_WORKER=1 the scrape worker (scripts/scrape-worker.ts) scrapes
            // websites and embeds companies continuously, so the daily run leaves both to it.
            const scrapeDedicated = process.env.SCRAPE_DEDICATED_WORKER === "1";
            const websiteScrapeResult = scrapeDedicated
              ? { requested: 0, successCount: 0, failureCount: 0, changedContentCount: 0, unchangedContentCount: 0 }
              : await scrapeCompanies({ limit: scrapeLimit });
            const ycProfileScrapeResult = await scrapeYcCompanyPages({ limit: scrapeLimit });
            const scrapeResult = combineScrapeSummaries(websiteScrapeResult, ycProfileScrapeResult);
            const foundersResult = await extractFounders();
            const githubResult = await enrichFoundersGithub();
            const founderSitesResult = await crawlFounderSites();
            const exaResult = await enrichFoundersExa();
            // LLM extraction of work history/education from YC bios and launch posts. Off unless
            // SYNC_FOUNDER_BACKGROUND_LIMIT is set; incremental (unchanged inputs are skipped).
            const founderBackgroundLimit = getSyncFounderBackgroundLimit();
            const founderBackgroundsResult = founderBackgroundLimit > 0 && process.env.OPENAI_API_KEY?.trim()
              ? await extractFounderBackgrounds({ limit: founderBackgroundLimit, maxDollars: getSyncFounderBackgroundMaxDollars() })
              : null;
            const vendorsResult = process.env.VENDOR_DEDICATED_WORKER === "1"
              ? { requested: 0, successCount: 0, failureCount: 0, browserInfraFailureCount: 0, relationshipsUpserted: 0,
                  foundVendorsCount: 0, noPublicDisclosureCount: 0, noWebsiteCount: 0, websiteUnreachableCount: 0 }
              : await enrichCompanyVendors({ limit: scrapeLimit });
            const embedResult = scrapeDedicated
              ? { requested: 0, embeddedCount: 0, skippedCount: 0, failedCount: 0 }
              : await embedCompanies({ limit: embedLimit });
            return {
              yc: ycResult,
              forbesAi50: forbesAi50Result,
              websiteScrape: websiteScrapeResult,
              ycProfileScrape: ycProfileScrapeResult,
              scrape: scrapeResult,
              embed: embedResult,
              founders: foundersResult,
              github: githubResult,
              founderSites: founderSitesResult,
              exa: exaResult,
              founderBackgrounds: founderBackgroundsResult,
              vendors: vendorsResult,
            };
          })(),
          runTimeoutMs,
          "Incremental sync run",
        );

        const finished = await queryOne<{ finished_at: string }>(
          `
            UPDATE sync_runs
            SET
              status = 'success',
              finished_at = NOW(),
              yc_total = @yc_total,
              yc_inserted = @yc_inserted,
              yc_updated = @yc_updated,
              yc_unchanged = @yc_unchanged,
              forbes_ai50_total = @forbes_ai50_total,
              forbes_ai50_inserted = @forbes_ai50_inserted,
              forbes_ai50_updated = @forbes_ai50_updated,
              forbes_ai50_unchanged = @forbes_ai50_unchanged,
              scrape_requested = @scrape_requested,
              scrape_success = @scrape_success,
              scrape_failed = @scrape_failed,
              scrape_changed = @scrape_changed,
              scrape_unchanged = @scrape_unchanged,
              website_scrape_requested = @website_scrape_requested,
              website_scrape_success = @website_scrape_success,
              website_scrape_failed = @website_scrape_failed,
              website_scrape_changed = @website_scrape_changed,
              website_scrape_unchanged = @website_scrape_unchanged,
              yc_profile_scrape_requested = @yc_profile_scrape_requested,
              yc_profile_scrape_success = @yc_profile_scrape_success,
              yc_profile_scrape_failed = @yc_profile_scrape_failed,
              yc_profile_scrape_changed = @yc_profile_scrape_changed,
              yc_profile_scrape_unchanged = @yc_profile_scrape_unchanged,
              vendor_enrichment_requested = @vendor_enrichment_requested,
              vendor_enrichment_success = @vendor_enrichment_success,
              vendor_enrichment_failed = @vendor_enrichment_failed,
              vendor_relationships_upserted = @vendor_relationships_upserted,
              embed_requested = @embed_requested,
              embed_success = @embed_success,
              embed_skipped = @embed_skipped,
              founders_extracted = @founders_extracted,
              founders_upserted = @founders_upserted,
              github_enriched = @github_enriched,
              github_failed = @github_failed,
              founder_sites_crawled = @founder_sites_crawled,
              founder_sites_failed = @founder_sites_failed,
              exa_founders_queried = @exa_founders_queried,
              exa_mentions_added = @exa_mentions_added,
              exa_backgrounds_fetched = @exa_backgrounds_fetched,
              error = NULL
            WHERE id = @id
            RETURNING finished_at
          `,
          {
            id: inserted.id,
            yc_total: yc.total,
            yc_inserted: yc.inserted,
            yc_updated: yc.updated,
            yc_unchanged: yc.unchanged,
            forbes_ai50_total: forbesAi50.total,
            forbes_ai50_inserted: forbesAi50.inserted,
            forbes_ai50_updated: forbesAi50.updated,
            forbes_ai50_unchanged: forbesAi50.unchanged,
            scrape_requested: scrape.requested,
            scrape_success: scrape.successCount,
            scrape_failed: scrape.failureCount,
            scrape_changed: scrape.changedContentCount,
            scrape_unchanged: scrape.unchangedContentCount,
            website_scrape_requested: websiteScrape.requested,
            website_scrape_success: websiteScrape.successCount,
            website_scrape_failed: websiteScrape.failureCount,
            website_scrape_changed: websiteScrape.changedContentCount,
            website_scrape_unchanged: websiteScrape.unchangedContentCount,
            yc_profile_scrape_requested: ycProfileScrape.requested,
            yc_profile_scrape_success: ycProfileScrape.successCount,
            yc_profile_scrape_failed: ycProfileScrape.failureCount,
            yc_profile_scrape_changed: ycProfileScrape.changedContentCount,
            yc_profile_scrape_unchanged: ycProfileScrape.unchangedContentCount,
            vendor_enrichment_requested: vendors.requested,
            vendor_enrichment_success: vendors.successCount,
            vendor_enrichment_failed: vendors.failureCount,
            vendor_relationships_upserted: vendors.relationshipsUpserted,
            embed_requested: embed.requested,
            embed_success: embed.embeddedCount,
            embed_skipped: embed.skippedCount,
            founders_extracted: founders.foundersExtracted,
            founders_upserted: founders.foundersUpserted,
            github_enriched: github.successCount,
            github_failed: github.failureCount,
            founder_sites_crawled: founderSites.successCount,
            founder_sites_failed: founderSites.failureCount,
            exa_founders_queried: exa.requested,
            exa_mentions_added: exa.mentionsAdded,
            exa_backgrounds_fetched: exa.backgroundsFetched,
          },
        );

        return {
          ok: true,
          status: "success",
          runId: inserted.id,
          trigger,
          startedAt: inserted.started_at,
          finishedAt: finished?.finished_at ?? new Date().toISOString(),
          scrapeLimit,
          embedLimit,
          yc,
          forbesAi50,
          scrape,
          websiteScrape,
          ycProfileScrape,
          embed,
          founders,
          github,
          founderSites,
          exa,
          founderBackgrounds,
          vendors,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await execute(
          `
            UPDATE sync_runs
            SET status = 'failed', finished_at = NOW(), error = @error
            WHERE id = @id
          `,
          { id: inserted.id, error: message },
        );
        throw error;
      }
    } finally {
      await advisoryUnlock(SYNC_LOCK_KEY, client);
    }
  });
}

export async function getLatestSyncStatus() {
  await initializeDatabase();

  const [latestRun, syncStateRows, backlog, founderBacklog] = await Promise.all([
    queryOne<SyncRunRow>(
      `
        SELECT
          id,
          trigger,
          status,
          started_at,
          finished_at,
          yc_total,
          yc_inserted,
          yc_updated,
          yc_unchanged,
          forbes_ai50_total,
          forbes_ai50_inserted,
          forbes_ai50_updated,
          forbes_ai50_unchanged,
          scrape_requested,
          scrape_success,
          scrape_failed,
          scrape_changed,
          scrape_unchanged,
          website_scrape_requested,
          website_scrape_success,
          website_scrape_failed,
          website_scrape_changed,
          website_scrape_unchanged,
          yc_profile_scrape_requested,
          yc_profile_scrape_success,
          yc_profile_scrape_failed,
          yc_profile_scrape_changed,
          yc_profile_scrape_unchanged,
          vendor_enrichment_requested,
          vendor_enrichment_success,
          vendor_enrichment_failed,
          vendor_relationships_upserted,
          embed_requested,
          embed_success,
          embed_skipped,
          founders_extracted,
          founders_upserted,
          github_enriched,
          github_failed,
          founder_sites_crawled,
          founder_sites_failed,
          exa_founders_queried,
          exa_mentions_added,
          error
        FROM sync_runs
        ORDER BY started_at DESC
        LIMIT 1
      `,
    ),
    query<{ key: string; value: string; updated_at: string }>(
      `
        SELECT key, value, updated_at
        FROM sync_state
      `,
    ),
    queryOne<{
      pending_scrape: string | number;
      pending_website_scrape: string | number;
      pending_yc_profile_scrape: string | number;
      pending_vendor_enrichment: string | number;
      pending_embed: string | number;
    }>(
      `
        SELECT
          COUNT(*) FILTER (WHERE needs_website_scrape = 1 OR needs_yc_profile_scrape = 1) AS pending_scrape,
          COUNT(*) FILTER (WHERE needs_website_scrape = 1) AS pending_website_scrape,
          COUNT(*) FILTER (WHERE needs_yc_profile_scrape = 1) AS pending_yc_profile_scrape,
          COUNT(*) FILTER (WHERE needs_vendor_enrichment = 1 OR EXISTS (
            SELECT 1 FROM vendor_jobs j WHERE j.company_id = companies.id AND j.status IN ('pending', 'running')
          )) AS pending_vendor_enrichment,
          COUNT(*) FILTER (WHERE needs_embed = 1) AS pending_embed
        FROM companies
      `,
    ),
    queryOne<{
      pending_github_enrich: string | number;
      pending_site_crawl: string | number;
      pending_exa_enrich: string | number;
      total_founders: string | number;
    }>(
      `
        SELECT
          COUNT(*) FILTER (WHERE needs_github_enrich = 1) AS pending_github_enrich,
          COUNT(*) FILTER (WHERE needs_site_crawl = 1) AS pending_site_crawl,
          COUNT(*) FILTER (WHERE needs_exa_enrich = 1) AS pending_exa_enrich,
          COUNT(*) AS total_founders
        FROM founders
      `,
    ),
  ]);

  return {
    latestRun,
    vendorQueue: await getVendorQueueStatus(),
    backlog: {
      pendingScrape: Number(backlog?.pending_scrape ?? 0),
      pendingWebsiteScrape: Number(backlog?.pending_website_scrape ?? 0),
      pendingYcProfileScrape: Number(backlog?.pending_yc_profile_scrape ?? 0),
      pendingVendorEnrichment: Number(backlog?.pending_vendor_enrichment ?? 0),
      pendingEmbed: Number(backlog?.pending_embed ?? 0),
      pendingFounderGithub: Number(founderBacklog?.pending_github_enrich ?? 0),
      pendingFounderSiteCrawl: Number(founderBacklog?.pending_site_crawl ?? 0),
      pendingFounderExa: Number(founderBacklog?.pending_exa_enrich ?? 0),
      totalFounders: Number(founderBacklog?.total_founders ?? 0),
    },
    syncState: Object.fromEntries(
      syncStateRows.map((row) => [
        row.key,
        {
          value: row.value,
          updatedAt: row.updated_at,
        },
      ]),
    ),
  };
}
