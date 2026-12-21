import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { closeDb, getDb, initializeDatabase } from "../lib/db";
import { WEBSITE_SNAPSHOT_SOURCE } from "../lib/snapshot-source";
import { embedCompanies } from "../scripts/embed-companies";
import { scrapeCompanies } from "../scripts/scrape-companies";

const testUrl = process.env.SYNC_TEST_DATABASE_URL;
const schema = `sync_test_${randomUUID().replaceAll("-", "")}`;
let admin: Pool;

before(async () => {
  if (!testUrl || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(testUrl).hostname)) throw new Error("Set SYNC_TEST_DATABASE_URL to disposable local Postgres");
  admin = new Pool({ connectionString: testUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const scoped = new URL(testUrl);
  scoped.searchParams.set("options", `-csearch_path=${schema}`);
  process.env.DATABASE_URL = scoped.href;
  await initializeDatabase();
});
beforeEach(async () => { await getDb().query("TRUNCATE companies CASCADE"); });
after(async () => { await closeDb(); if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); } });

async function company(id: number, website: string | null, flags: { scrape?: number; embed?: number } = {}) {
  await getDb().query(
    "INSERT INTO companies(id,name,website,needs_scrape,needs_website_scrape,needs_embed) VALUES ($1,$2,$3,$4,$4,$5)",
    [id, `Company ${id}`, website, flags.scrape ?? 1, flags.embed ?? 1],
  );
}

async function attempt(id: number, hoursAgo: number, error: string | null) {
  await getDb().query(
    `INSERT INTO website_snapshots(company_id,website_url,content_markdown,content_hash,source,error,scraped_at,updated_at)
     VALUES ($1,'https://x.test','','',$2,$3,NOW() - make_interval(hours => $4::int),NOW())`,
    [id, WEBSITE_SNAPSHOT_SOURCE, error, hoursAgo],
  );
}

test("scraping takes never-tried companies first and backs off recent failures", async () => {
  await company(1, "https://recent-failure.test");
  await attempt(1, 1, "HTTP 503");
  await company(2, "https://old-failure.test");
  await attempt(2, 48, "HTTP 503");
  await company(3, "https://never.test");
  await company(4, null);
  const seen: string[] = [];
  const summary = await scrapeCompanies({ limit: 10, scrape: async (website) => { seen.push(website); return `# ${website}`; } });
  assert.deepEqual(seen.sort(), ["https://never.test", "https://old-failure.test"]);
  assert.equal(summary.requested, 2);
  const rows = (await getDb().query("SELECT id, needs_website_scrape, needs_embed FROM companies ORDER BY id")).rows;
  assert.deepEqual(rows.map((row) => [row.id, row.needs_website_scrape]), [[1, 1], [2, 0], [3, 0], [4, 1]]);

  // The limit goes to companies never tried before older retries.
  await getDb().query("TRUNCATE companies CASCADE");
  await company(5, "https://old.test");
  await attempt(5, 48, "timeout");
  await company(6, "https://new.test");
  const first: string[] = [];
  await scrapeCompanies({ limit: 1, scrape: async (website) => { first.push(website); return "ok"; } });
  assert.deepEqual(first, ["https://new.test"]);
});

test("a failed scrape is not picked again on the next pass", async () => {
  await company(1, "https://down.test");
  let calls = 0;
  const failing = async () => { calls += 1; throw new Error("unreachable"); };
  assert.equal((await scrapeCompanies({ limit: 10, scrape: failing })).failureCount, 1);
  assert.equal((await scrapeCompanies({ limit: 10, scrape: failing })).requested, 0);
  assert.equal(calls, 1);
  assert.equal((await getDb().query("SELECT needs_website_scrape FROM companies")).rows[0].needs_website_scrape, 1);
});

test("a stopping worker starts no new scrapes", async () => {
  await company(1, "https://a.test");
  await company(2, "https://b.test");
  let stopping = false;
  const seen: string[] = [];
  const summary = await scrapeCompanies({ limit: 10, concurrency: 1, shouldStop: () => stopping, scrape: async (website) => { seen.push(website); stopping = true; return "ok"; } });
  assert.equal(seen.length, 1);
  assert.equal(summary.requested, 1);
});

test("embedding waits for a queued first scrape but not for retries or companies without a site", async () => {
  await company(1, "https://queued.test");
  await company(2, "https://retry.test");
  await attempt(2, 1, "HTTP 503");
  await company(3, null);
  await company(4, "https://done.test", { scrape: 0 });
  const embed = async () => [0.1, 0.2];
  const embeddedIds = async () => (await getDb().query("SELECT company_id FROM company_embeddings ORDER BY company_id")).rows.map((row) => row.company_id);
  const summary = await embedCompanies({ limit: 10, awaitScrape: true, embed });
  assert.equal(summary.embeddedCount, 3);
  assert.deepEqual(await embeddedIds(), [2, 3, 4]);
  const flags = (await getDb().query("SELECT id, needs_embed FROM companies ORDER BY id")).rows.map((row) => [row.id, row.needs_embed]);
  assert.deepEqual(flags, [[1, 1], [2, 0], [3, 0], [4, 0]]);

  // The daily sync (awaitScrape off) still embeds everything flagged.
  await embedCompanies({ limit: 10, embed });
  assert.deepEqual(await embeddedIds(), [1, 2, 3, 4]);
});
