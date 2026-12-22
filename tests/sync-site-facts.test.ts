import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { closeDb, getDb, initializeDatabase } from "../lib/db";
import { ScrapeRateLimitError } from "../lib/scrape-policy";
import { checkSiteFacts } from "../scripts/extract-site-facts";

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
after(async () => { await closeDb(); if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); } });

test("a rate-limited company stays queued, and is forgotten once another process has checked it", async () => {
  await getDb().query("INSERT INTO companies(id,name,website,source_kind) VALUES (1,'A','https://a.test','list'),(2,'B','https://b.test','list')");
  const extract = async () => { throw new ScrapeRateLimitError(60_000, 429); };
  const first = await checkSiteFacts({ extract });
  assert.equal(first.rateLimited, 2);
  assert.equal(first.waiting, 2);
  assert.equal((await getDb().query("SELECT 1 FROM companies WHERE site_facts_checked_at IS NULL")).rowCount, 2);

  await getDb().query("UPDATE companies SET site_facts_checked_at = NOW() WHERE id = 1");
  const second = await checkSiteFacts({ extract });
  assert.equal(second.requested, 0, "the other company is still waiting for its cooldown");
  assert.equal(second.waiting, 1);

  await getDb().query("UPDATE companies SET site_facts_checked_at = NOW() WHERE id = 2");
  assert.equal((await checkSiteFacts({ extract })).waiting, 0);
});
