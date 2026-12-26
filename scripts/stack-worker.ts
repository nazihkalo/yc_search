import { setTimeout as sleep } from "node:timers/promises";

import { closeDb, initializeDatabase, queryOne } from "../lib/db";
import { claim, crawlHealth, defaultKinds, forceDue, runJob, scheduleJobs } from "../lib/stack/jobs";

// npm run stack:worker -- --continuous [--concurrency=8]     long-running service; run as many as needed
// npm run stack:worker                                        run everything that is due, then exit
// npm run stack:worker -- --status                            queue depth, lag and what is failing
//   --kinds=source,provider,story,probe,discover,expand,profile,classify,merge,identity,anchor,maintain
//   --force[=Pinecone,a16z]                                   treat recurring jobs (or the named ones) as due now
async function main() {
  const args = process.argv.slice(2);
  const known = ["--continuous", "--status", "--force"];
  const bad = args.filter((arg) => !known.includes(arg) && !/^--(concurrency|kinds|force)=/.test(arg));
  if (bad.length) throw new Error(`Unknown arguments: ${bad.join(", ")}`);
  const value = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const concurrency = Number(value("concurrency") ?? process.env.STACK_CONCURRENCY ?? 8);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) throw new Error("Concurrency must be between 1 and 64");
  const kinds = value("kinds")?.split(",").filter(Boolean) ?? defaultKinds();
  const continuous = args.includes("--continuous");
  await initializeDatabase();
  if (args.includes("--status")) { console.log(JSON.stringify(await crawlHealth(), null, 2)); return; }
  await scheduleJobs();
  const force = args.find((arg) => arg === "--force" || arg.startsWith("--force="));
  if (force) console.log(JSON.stringify({ event: "stack_forced", jobs: await forceDue(value("kinds") ? kinds : ["source", "provider"], value("force")?.split(",").filter(Boolean)) }));

  let stopping = false;
  const stop = new AbortController();
  const handleStop = () => { stopping = true; stop.abort(); };
  process.once("SIGTERM", handleStop);
  process.once("SIGINT", handleStop);
  const nap = (ms: number) => sleep(ms, undefined, { signal: stop.signal }).catch(() => undefined);
  const ready = async () => (await queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM stack_jobs
    WHERE (status = 'pending' AND available_at <= NOW() OR status = 'running') AND (@kinds::text IS NULL OR kind = ANY(string_to_array(@kinds, ',')))`, { kinds: kinds.join(",") }))!.n;

  const totals = { done: 0, failed: 0 };
  let lastSchedule = Date.now(), lastReport = Date.now();
  const loop = async () => {
    while (!stopping) {
      const job = await claim(kinds);
      if (job) {
        const outcome = await runJob(job);
        if (outcome.ok) totals.done++; else totals.failed++;
        // Story jobs are the bulk; log the ones that matter and every failure.
        if (!outcome.ok || (job.kind !== "story" && job.kind !== "profile")) console.log(JSON.stringify({ event: "stack_job", ...outcome }));
        continue;
      }
      // Nothing claimable: either the queue is empty or every ready job's site is cooling down.
      if (!continuous && (await ready()) === 0) return;
      await nap(continuous ? 5_000 : 1_000);
    }
  };
  const housekeeping = async () => {
    while (!stopping && continuous) {
      await nap(30_000);
      if (Date.now() - lastSchedule > 600_000) { lastSchedule = Date.now(); await scheduleJobs().catch((error) => console.error(error)); }
      if (Date.now() - lastReport > 300_000) { lastReport = Date.now(); const health = await crawlHealth(); console.log(JSON.stringify({ event: "stack_health", ...totals, queue: health.queue, lag: health.lag, failing: health.failing.length })); }
    }
  };
  await Promise.all([...Array.from({ length: concurrency }, loop), housekeeping()]);
  const health = await crawlHealth();
  console.log(JSON.stringify({ event: "stack_worker_done", ...totals, flow: health.flow, failing: health.failing }));
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
