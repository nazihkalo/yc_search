import { setTimeout as sleep } from "node:timers/promises";
import { closeDb, initializeDatabase } from "../lib/db";
import { getVendorEnrichmentConcurrency } from "../lib/env";
import { getVendorQueueStatus } from "../lib/vendor-jobs";
import { requireVendorPilot } from "../lib/vendor-pilot";
import { enrichCompanyVendors } from "./enrich-company-vendors";

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== "--continuous" && arg !== "--status" && !arg.startsWith("--limit=") && !arg.startsWith("--pilot="));
  if (unknown.length) throw new Error(`Unknown arguments: ${unknown.join(", ")}`);
  const limit = Number(args.find((arg) => arg.startsWith("--limit="))?.slice(8) ?? 25);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error("Limit must be between 1 and 1000");
  const pilotId = args.find((arg) => arg.startsWith("--pilot="))?.slice(8) ?? process.env.VENDOR_PILOT_ID;
  if (pilotId === "") throw new Error("Pilot name is required");
  await initializeDatabase();
  if (args.includes("--status")) {
    console.log(JSON.stringify(await getVendorQueueStatus(), null, 2));
    return;
  }
  if (pilotId) await requireVendorPilot(pilotId);
  // A batch ends when its slowest company does, so every lane but one idles at the
  // end of each batch. Running continuously, a batch holds at least 25 companies
  // per lane, so raising VENDOR_ENRICHMENT_CONCURRENCY does not shorten batches.
  const batchSize = args.includes("--continuous") ? Math.max(limit, getVendorEnrichmentConcurrency() * 25) : limit;
  let stopping = false;
  const stop = new AbortController();
  // On a deploy Railway sends SIGTERM and waits the service's Draining time (210 s, set in
  // the service's Teardown settings; railway.json's drainingSeconds is not applied) before
  // killing the container. Claim nothing new and let companies in progress finish (each is
  // capped at VENDOR_COMPANY_TIMEOUT_MS), so their leases are not left to expire. The start
  // command must run tsx directly under tini: npm exits on SIGTERM without waiting for this
  // process, which ends the container before the handler below can drain.
  const handleStop = () => {
    if (!stopping) console.log(JSON.stringify({ event: "vendor_worker_stopping" }));
    stopping = true; stop.abort();
  };
  process.once("SIGTERM", handleStop);
  process.once("SIGINT", handleStop);
  try {
    do {
      const summary = await enrichCompanyVendors({ limit: batchSize, pilotId, shouldStop: () => stopping });
      console.log(JSON.stringify({ event: "vendor_batch", ...summary, queue: await getVendorQueueStatus() }));
      if (stopping) console.log(JSON.stringify({ event: "vendor_worker_drained" }));
      // If no company succeeded and the browser runtime failed, the process is
      // unhealthy (e.g. PID/thread exhaustion). Exit non-zero so the platform
      // restarts the container instead of draining the queue with failures.
      if (summary.browserInfraFailureCount > 0 && summary.successCount === 0) {
        throw new Error(`Browser runtime unhealthy: ${summary.browserInfraFailureCount} browser-worker failures and no successes in batch`);
      }
      if (!args.includes("--continuous") || stopping) break;
      // Keep idle workers cheap; ready jobs continue immediately after a full batch.
      if (summary.requested < batchSize) await sleep(15_000, undefined, { signal: stop.signal }).catch((error) => {
        if (!stopping) throw error;
      });
    } while (!stopping);
  } finally {
    process.removeListener("SIGTERM", handleStop);
    process.removeListener("SIGINT", handleStop);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
