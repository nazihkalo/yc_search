import { randomUUID } from "node:crypto";

import { execute, query, queryOne, withTransaction } from "../db";

// A Postgres-backed crawl queue. Workers on any number of machines claim jobs
// with SKIP LOCKED, hold them on a renewable lease, and share one clock per
// site so adding workers never raises the load on a single vendor.

export type Job = { id: number; kind: string; key: string; domain: string | null; payload: Record<string, unknown>; attempts: number; lease_token: string; interval_seconds: number | null; last_result: Record<string, unknown> | null };
export type JobResult = { changed?: boolean; result?: Record<string, unknown> };
export type NewJob = { kind: string; key: string; domain?: string | null; payload?: Record<string, unknown>; priority?: number; intervalSeconds?: number | null; delaySeconds?: number };

const number = (key: string, fallback: number) => { const value = Number(process.env[key]); return Number.isFinite(value) && value > 0 ? value : fallback; };
export const queueSettings = () => ({
  leaseSeconds: number("STACK_LEASE_SECONDS", 300),
  /** Gap between two jobs on one site, across all workers. */
  domainGapSeconds: number("STACK_DOMAIN_GAP_SECONDS", 3),
  maxAttempts: number("STACK_MAX_ATTEMPTS", 5),
  /** An unchanged page is checked less often, up to this multiple of its base interval. */
  maxBackoff: number("STACK_MAX_BACKOFF", 4),
});

/** Adds a job, or leaves an existing one alone unless `reset` asks for an immediate rerun. */
export async function enqueue(job: NewJob, options: { reset?: boolean } = {}) {
  return execute(`INSERT INTO stack_jobs (kind, key, domain, payload, priority, base_interval_seconds, interval_seconds, available_at)
    VALUES (@kind, @key, @domain, @payload::jsonb, @priority, @interval, @interval, NOW() + make_interval(secs => @delay))
    ON CONFLICT (kind, key) DO UPDATE SET domain = EXCLUDED.domain, payload = EXCLUDED.payload, priority = EXCLUDED.priority,
      base_interval_seconds = EXCLUDED.base_interval_seconds,
      interval_seconds = CASE WHEN stack_jobs.base_interval_seconds IS DISTINCT FROM EXCLUDED.base_interval_seconds THEN EXCLUDED.interval_seconds ELSE stack_jobs.interval_seconds END,
      status = CASE WHEN @reset AND stack_jobs.status <> 'running' THEN 'pending' ELSE stack_jobs.status END,
      attempts = CASE WHEN @reset AND stack_jobs.status <> 'running' THEN 0 ELSE stack_jobs.attempts END,
      available_at = CASE WHEN @reset AND stack_jobs.status <> 'running' THEN EXCLUDED.available_at ELSE stack_jobs.available_at END`,
  { kind: job.kind, key: job.key, domain: job.domain ?? null, payload: JSON.stringify(job.payload ?? {}), priority: job.priority ?? 0,
    interval: job.intervalSeconds ?? null, delay: job.delaySeconds ?? 0, reset: Boolean(options.reset) });
}

/** Claims the most urgent ready job whose site is free, or null when nothing is ready. */
export async function claim(kinds?: string[]): Promise<Job | null> {
  const settings = queueSettings();
  // A site taken by another worker between select and lock costs one retry.
  for (let attempt = 0; attempt < 5; attempt++) {
    const outcome = await withTransaction(async (client) => {
      const job = await queryOne<Job>(`
        SELECT j.id::int AS id, j.kind, j.key, j.domain, j.payload, j.attempts, j.lease_token, j.interval_seconds, j.last_result
        FROM stack_jobs j LEFT JOIN stack_domains d ON d.domain = j.domain
        WHERE ((j.status = 'pending' AND j.available_at <= NOW()) OR (j.status = 'running' AND j.lease_expires_at <= NOW()))
          AND (j.domain IS NULL OR d.domain IS NULL OR d.next_allowed_at <= NOW())
          AND (@kinds::text IS NULL OR j.kind = ANY(string_to_array(@kinds, ',')))
        ORDER BY j.priority DESC, j.available_at, j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED`, { kinds: kinds?.join(",") ?? null }, client);
      if (!job) return null;
      if (job.domain) {
        const held = await queryOne(`INSERT INTO stack_domains (domain, next_allowed_at) VALUES (@domain, NOW() + make_interval(secs => @lease))
          ON CONFLICT (domain) DO UPDATE SET next_allowed_at = EXCLUDED.next_allowed_at WHERE stack_domains.next_allowed_at <= NOW() RETURNING domain`,
        { domain: job.domain, lease: settings.leaseSeconds }, client);
        if (!held) return "busy" as const;
      }
      job.lease_token = randomUUID();
      job.attempts += 1;
      await execute(`UPDATE stack_jobs SET status = 'running', attempts = @attempts, lease_token = @token,
        lease_expires_at = NOW() + make_interval(secs => @lease) WHERE id = @id`,
      { id: job.id, attempts: job.attempts, token: job.lease_token, lease: settings.leaseSeconds }, client);
      return job;
    });
    if (outcome !== "busy") return outcome;
  }
  return null;
}

/** Extends a running job's lease and its hold on the site. False means another worker now owns it. */
export async function renew(job: Job) {
  // One statement, so a renewal racing the job's completion cannot re-hold a site that was just released.
  const owned = await query(`WITH owned AS (
      UPDATE stack_jobs SET lease_expires_at = NOW() + make_interval(secs => @lease)
      WHERE id = @id AND lease_token = @token AND status = 'running' RETURNING domain
    ), held AS (
      UPDATE stack_domains d SET next_allowed_at = NOW() + make_interval(secs => @lease) FROM owned WHERE d.domain = owned.domain RETURNING 1
    ) SELECT 1 FROM owned`, { id: job.id, token: job.lease_token, lease: queueSettings().leaseSeconds });
  return owned.length === 1;
}

const release = (job: Job, seconds: number, limited: boolean) => job.domain
  ? execute(`UPDATE stack_domains SET next_allowed_at = NOW() + make_interval(secs => @seconds),
      rate_limited = CASE WHEN @limited THEN rate_limited + 1 ELSE 0 END WHERE domain = @domain`, { domain: job.domain, seconds, limited })
  : Promise.resolve(0);

export async function complete(job: Job, outcome: JobResult = {}) {
  const settings = queueSettings();
  const changed = outcome.changed !== false;
  await execute(`UPDATE stack_jobs SET attempts = 0, last_error = NULL, lease_token = NULL, lease_expires_at = NULL, last_run_at = NOW(),
      last_result = @result::jsonb, last_changed_at = CASE WHEN @changed THEN NOW() ELSE last_changed_at END,
      status = CASE WHEN base_interval_seconds IS NULL THEN 'done' ELSE 'pending' END,
      interval_seconds = CASE WHEN base_interval_seconds IS NULL THEN NULL WHEN @changed THEN base_interval_seconds
        ELSE LEAST(base_interval_seconds * @backoff, interval_seconds * 1.5)::int END,
      available_at = NOW() + make_interval(secs => CASE WHEN base_interval_seconds IS NULL THEN 0 WHEN @changed THEN base_interval_seconds
        ELSE LEAST(base_interval_seconds * @backoff, interval_seconds * 1.5)::int END)
    WHERE id = @id AND lease_token = @token`,
  { id: job.id, token: job.lease_token, result: JSON.stringify(outcome.result ?? {}), changed, backoff: settings.maxBackoff });
  await release(job, settings.domainGapSeconds, false);
}

/**
 * Retries with exponential backoff. A recurring job never dies: after the last
 * attempt it waits a day and starts over, and shows up as failing in the health
 * report. `retryAfterSeconds` is the site's own request to slow down.
 */
export async function fail(job: Job, error: string, retryAfterSeconds = 0) {
  const settings = queueSettings();
  const delay = Math.min(86_400, Math.max(60 * 2 ** (job.attempts - 1), retryAfterSeconds));
  await execute(`UPDATE stack_jobs SET lease_token = NULL, lease_expires_at = NULL, last_run_at = NOW(), last_error = @error,
      status = CASE WHEN attempts >= @max AND base_interval_seconds IS NULL THEN 'dead' ELSE 'pending' END,
      available_at = NOW() + make_interval(secs => CASE WHEN attempts >= @max THEN 86400 ELSE @delay END)
    WHERE id = @id AND lease_token = @token`, { id: job.id, token: job.lease_token, error: error.slice(0, 500), max: settings.maxAttempts, delay });
  // A site that asked us to slow down gets a growing pause that covers all its jobs.
  await release(job, retryAfterSeconds ? Math.min(3600, Math.max(retryAfterSeconds, 300)) : settings.domainGapSeconds, retryAfterSeconds > 0);
}

export async function queueStatus() {
  return query<{ kind: string; ready: number; waiting: number; running: number; failing: number; dead: number; done: number }>(`
    SELECT kind,
      COUNT(*) FILTER (WHERE status = 'pending' AND available_at <= NOW())::int AS ready,
      COUNT(*) FILTER (WHERE status = 'pending' AND available_at > NOW())::int AS waiting,
      COUNT(*) FILTER (WHERE status = 'running')::int AS running,
      COUNT(*) FILTER (WHERE status = 'pending' AND attempts >= 3)::int AS failing,
      COUNT(*) FILTER (WHERE status = 'dead')::int AS dead,
      COUNT(*) FILTER (WHERE status = 'done')::int AS done
    FROM stack_jobs GROUP BY kind ORDER BY kind`);
}
