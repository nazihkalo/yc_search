import { setTimeout as sleep } from "node:timers/promises";

import { closeDb, initializeDatabase, queryOne } from "../lib/db";
import { claim, forceDue, runJob } from "../lib/stack/jobs";
import { renormalize, schedulePricing } from "../lib/stack/pricing/store";
import { closeScrapeBrowsers } from "../lib/scrape-browser";

// Reads vendors' public pricing pages; see docs/pricing.md. Needs OPENAI_API_KEY.
// npm run pricing:work                                  long-running service
// npm run pricing:worker                                everything that is due, then exit
// npm run pricing:worker -- --vendors=Sentry,Datadog    these vendors now, then exit
//   --concurrency=8   --force (everything now)   --status   --renormalize (apply new rules to stored pages only)
async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const bad = args.filter((arg) => !["--continuous", "--status", "--force", "--renormalize"].includes(arg) && !/^--(concurrency|vendors)=/.test(arg));
  if (bad.length) throw new Error(`Unknown arguments: ${bad.join(", ")}`);
  const concurrency = Number(value("concurrency") ?? process.env.PRICING_CONCURRENCY ?? 6), continuous = args.includes("--continuous");
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 32) throw new Error("Concurrency must be between 1 and 32");
  await initializeDatabase();
  if (args.includes("--status")) { console.log(JSON.stringify(await status(), null, 2)); return; }
  const redone = await renormalize();
  if (redone) console.log(JSON.stringify({ event: "pricing_renormalized", vendors: redone }));
  if (args.includes("--renormalize")) return;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is needed to read pricing pages");
  const vendors = value("vendors")?.split(",").filter(Boolean);
  const scheduled = await schedulePricing(vendors);
  if (vendors && !scheduled) throw new Error(`No tool with a category and a website is named ${vendors.join(" or ")}`);
  if (args.includes("--force")) await forceDue(["pricing"]);

  let stopping = false, scheduledAt = Date.now();
  const stop = new AbortController(), handleStop = () => { stopping = true; stop.abort(); };
  process.once("SIGTERM", handleStop); process.once("SIGINT", handleStop);
  const nap = (ms: number) => sleep(ms, undefined, { signal: stop.signal }).catch(() => undefined);
  const waiting = async () => (await queryOne<{ n: number }>("SELECT COUNT(*)::int AS n FROM stack_jobs WHERE kind = 'pricing' AND (status = 'running' OR status = 'pending' AND available_at <= NOW())"))!.n;
  const totals = { done: 0, failed: 0, input: 0, output: 0 };
  await Promise.all([...Array.from({ length: concurrency }, async () => {
    while (!stopping) {
      const job = await claim(["pricing"]);
      if (job) {
        const outcome = await runJob(job) as { ok: boolean; input?: number; output?: number };
        if (outcome.ok) totals.done++; else totals.failed++;
        totals.input += outcome.input ?? 0; totals.output += outcome.output ?? 0;
        console.log(JSON.stringify({ event: "pricing_job", ...outcome }));
      } else if (!continuous && (await waiting()) === 0) return;
      else await nap(continuous ? 30_000 : 1_000);
    }
  }), (async () => {
    // New tools and newly given categories join without a restart.
    while (!stopping && continuous) { await nap(60_000); if (Date.now() - scheduledAt > 3_600_000) { scheduledAt = Date.now(); await schedulePricing().catch((error) => console.error(error)); } }
  })()]);
  console.log(JSON.stringify({ event: "pricing_worker_done", ...totals, ...await status() }));
}

const status = () => queryOne(`SELECT
  (SELECT jsonb_object_agg(status, n) FROM (SELECT status, COUNT(*)::int AS n FROM stack_pricing GROUP BY 1) s) AS vendors,
  (SELECT COUNT(*)::int FROM stack_pricing_plans) AS plans, (SELECT COUNT(*)::int FROM stack_pricing_rates) AS rates, (SELECT COUNT(price)::int FROM stack_pricing_rates) AS comparable_rates,
  (SELECT COUNT(*)::int FROM stack_pricing WHERE changed_at > NOW() - INTERVAL '7 days') AS changed_7d,
  (SELECT COUNT(*)::int FROM stack_jobs WHERE kind = 'pricing' AND status = 'pending' AND available_at <= NOW()) AS due,
  (SELECT COUNT(*)::int FROM stack_jobs WHERE kind = 'pricing' AND attempts >= 3) AS failing`);

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => { closeScrapeBrowsers(); await closeDb(); });
