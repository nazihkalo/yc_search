import { crawlHealth } from "../../../../../lib/stack/jobs";

export const dynamic = "force-dynamic";

// For uptime checks: the site is up, and how far behind the crawl is.
export async function GET() {
  const health = await crawlHealth();
  return Response.json({ ok: true, oldestReadySeconds: (health.lag as { oldest_ready_seconds: number }).oldest_ready_seconds, failing: health.failing.length, links: (health.flow as { links: number }).links });
}
