import { pathToFileURL } from "node:url";

import pLimit from "p-limit";

import { closeDb, execute, initializeDatabase, query } from "../lib/db";
import { getYcProfileFetchTimeoutMs } from "../lib/env";
import { fetchYcCompanyProfileSnapshot } from "../lib/yc-company-page";
import { saveYcProfileExtras } from "../lib/yc-profile-extras";

/**
 * Backfill/refresh YC page extras (founder headshots and YC ids, former founders, primary
 * partner, launches, company photos, "Hear from the founders") for YC companies.
 *
 *   tsx scripts/sync-yc-profile-extras.ts --limit=20 [--company-id=123] [--stale-days=30]
 *                                         [--concurrency=2] [--delay-ms=750]
 *
 * Polite by default: 2 pages in flight with a pause between requests per worker.
 */

function numberArg(name: string, fallback: number) {
  const argument = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (!argument) return fallback;
  const parsed = Number(argument.split("=")[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type YcExtrasSyncSummary = {
  requested: number;
  success: number;
  failed: number;
  imagesDownloaded: number;
  imagesReused: number;
  imageFailures: number;
  formerFoundersAdded: number;
  launches: number;
  photos: number;
  answers: number;
};

export async function syncYcProfileExtras(options: {
  limit: number;
  companyId?: number | null;
  staleDays?: number;
  concurrency?: number;
  delayMs?: number;
}): Promise<YcExtrasSyncSummary> {
  await initializeDatabase();
  const staleDays = options.staleDays ?? 30;
  const candidates = options.companyId
    ? await query<{ id: number; name: string; url: string }>(
        "SELECT id, name, url FROM companies WHERE id = @id AND source_kind = 'yc' AND COALESCE(url, '') <> ''",
        { id: options.companyId },
      )
    : await query<{ id: number; name: string; url: string }>(
        `
          SELECT id, name, url FROM companies
          WHERE source_kind = 'yc' AND COALESCE(url, '') <> ''
            AND (yc_extras_fetched_at IS NULL OR yc_extras_fetched_at < NOW() - make_interval(days => @stale_days))
          ORDER BY yc_extras_fetched_at ASC NULLS FIRST, top_company DESC, id DESC
          LIMIT @limit
        `,
        { limit: options.limit, stale_days: staleDays },
      );

  const summary: YcExtrasSyncSummary = {
    requested: candidates.length,
    success: 0,
    failed: 0,
    imagesDownloaded: 0,
    imagesReused: 0,
    imageFailures: 0,
    formerFoundersAdded: 0,
    launches: 0,
    photos: 0,
    answers: 0,
  };
  const limit = pLimit(Math.max(1, options.concurrency ?? 2));
  const delayMs = options.delayMs ?? 750;
  const timeoutMs = getYcProfileFetchTimeoutMs();
  let done = 0;

  await Promise.all(
    candidates.map((company) =>
      limit(async () => {
        try {
          let snapshot: Awaited<ReturnType<typeof fetchYcCompanyProfileSnapshot>> | null = null;
          for (let attempt = 1; attempt <= 3 && !snapshot; attempt += 1) {
            try {
              snapshot = await fetchYcCompanyProfileSnapshot(company.url, { timeoutMs });
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              const retryable = /429|50[234]|timed out|fetch failed|ECONNRESET/.test(message);
              if (!retryable || attempt === 3) throw error;
              await sleep(2000 * attempt * (message.includes("429") ? 5 : 1));
            }
          }
          if (!snapshot?.extras) throw new Error("YC page had no structured payload");
          const stats = await saveYcProfileExtras(company.id, snapshot.extras);
          summary.success += 1;
          summary.imagesDownloaded += stats.imagesDownloaded;
          summary.imagesReused += stats.imagesReused;
          summary.imageFailures += stats.imageFailures;
          summary.formerFoundersAdded += stats.formerFoundersAdded;
          summary.launches += stats.launches;
          summary.photos += stats.photos;
          summary.answers += stats.answers;
        } catch (error) {
          summary.failed += 1;
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`YC extras failed for ${company.id} (${company.name}): ${message}`);
          await execute(
            "UPDATE companies SET yc_extras_error = @error, yc_extras_fetched_at = NOW() WHERE id = @id",
            { id: company.id, error: message.slice(0, 500) },
          );
        } finally {
          done += 1;
          if (done % 25 === 0 || done === candidates.length) {
            console.log(`yc-extras ${done}/${candidates.length} ok:${summary.success} fail:${summary.failed}`);
          }
          await sleep(delayMs);
        }
      }),
    ),
  );

  return summary;
}

async function main() {
  const summary = await syncYcProfileExtras({
    limit: numberArg("limit", 50),
    companyId: numberArg("company-id", 0) || null,
    staleDays: numberArg("stale-days", 30),
    concurrency: numberArg("concurrency", 2),
    delayMs: numberArg("delay-ms", 750),
  });
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDb();
    });
}
