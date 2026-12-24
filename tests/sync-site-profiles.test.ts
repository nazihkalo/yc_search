import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { getCompanyDetail } from "../lib/company-details";
import { closeDb, getDb, initializeDatabase } from "../lib/db";
import { ScrapeRateLimitError } from "../lib/scrape-policy";
import type { SiteProfile } from "../lib/site-profile";
import { checkSiteProfiles, retryDelayMs } from "../scripts/check-site-profiles";

const testUrl = process.env.SYNC_TEST_DATABASE_URL;
const schema = `sync_test_${randomUUID().replaceAll("-", "")}`;
let admin: Pool;

before(async () => {
  if (!testUrl || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(testUrl).hostname)) throw new Error("Set SYNC_TEST_DATABASE_URL to disposable local Postgres");
  admin = new Pool({ connectionString: testUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const scoped = new URL(testUrl);
  scoped.searchParams.set("options", `-csearch_path=${schema},public`);
  process.env.DATABASE_URL = scoped.href;
  await initializeDatabase();
});
after(async () => { await closeDb(); if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); } });

const PROFILE: SiteProfile = { description: "Robots that learn from one demonstration.", location: "Berlin, Germany", foundedYear: 2019, linkedinUrl: "https://www.linkedin.com/company/acme", xUrl: null, githubUrl: null, youtubeUrl: null, careersUrl: null };
const day = 86_400_000;

test("fills only what is missing, leaves YC alone, and retries failures later without losing facts", async () => {
  const db = getDb();
  await db.query(`INSERT INTO companies(id,name,website,source_kind,one_liner,founded_year_estimate,founded_year_estimate_source,needs_embed) VALUES
    (1,'Empty','https://a.test','list',NULL,NULL,'none_wikidata',0),
    (2,'Known','https://b.test','list','Kept.',2001,'wikidata',0),
    (3,'Not asked','https://c.test','list',NULL,NULL,NULL,0),
    (4,'YC','https://d.test','yc',NULL,NULL,'none_wikidata',0),
    (5,'Down','https://e.test','list',NULL,NULL,NULL,0),
    (6,'No site',NULL,'list',NULL,NULL,NULL,0)`);
  const read = async (company: { id: number; website: string }) => {
    if (company.id === 5) throw new Error("HTTP 503");
    return { url: company.website, profile: PROFILE };
  };
  const first = await checkSiteProfiles({ read });
  assert.deepEqual([first.requested, first.checked, first.failed], [4, 3, 1]);
  const rows = (await db.query("SELECT id, one_liner, founded_year_estimate AS year, founded_year_estimate_source AS source, needs_embed FROM companies ORDER BY id")).rows;
  assert.deepEqual(rows[0], { id: 1, one_liner: PROFILE.description, year: 2019, source: "site_markup", needs_embed: 1 });
  assert.deepEqual(rows[1], { id: 2, one_liner: "Kept.", year: 2001, source: "wikidata", needs_embed: 0 });
  assert.deepEqual([rows[2].year, rows[2].source], [null, null], "Wikidata has not been asked yet");
  assert.equal(rows[3].one_liner, null);
  assert.equal((await checkSiteProfiles({ read })).requested, 0, "nothing is due");

  await db.query("UPDATE companies SET founded_year_estimate_source = 'none_wikidata' WHERE id = 3");
  await checkSiteProfiles({ read });
  assert.equal((await db.query("SELECT founded_year_estimate AS year FROM companies WHERE id = 3")).rows[0].year, 2019, "used once Wikidata had none");

  await db.query("UPDATE company_site_profiles SET next_check_at = NOW() - INTERVAL '1 minute' WHERE company_id = 1");
  await checkSiteProfiles({ read: async () => { throw new ScrapeRateLimitError(3 * day, 429); } });
  const kept = (await db.query("SELECT location, failures, next_check_at > NOW() + INTERVAL '2 days 23 hours' AS waits FROM company_site_profiles WHERE company_id = 1")).rows[0];
  assert.deepEqual(kept, { location: "Berlin, Germany", failures: 1, waits: true });
});

test("a profile shows the stored facts and funding rounds", async () => {
  await getDb().query("UPDATE companies SET site_funding_total_usd = 5000000000 WHERE id = 1");
  await getDb().query("INSERT INTO company_funding_rounds(company_id,stage,amount_usd,announced,lead_investors,quote,source_url) VALUES (1,'seed',5000000000,'2024-03','[\"Fund\"]','q','https://a.test/news'), (1,'unknown',NULL,NULL,'[]','q','https://a.test/empty')");
  const detail = await getCompanyDetail(1);
  assert.equal(detail?.all_locations, "Berlin, Germany");
  assert.deepEqual(detail?.founded, { year: 2019, approximate: false });
  assert.equal(detail?.funding, "$5B raised, per its website");
  assert.deepEqual(detail?.funding_rounds, [{ stage: "seed", amount_usd: 5_000_000_000, announced: "2024-03", lead_investors: ["Fund"], source_url: "https://a.test/news" }]);
  assert.deepEqual(detail?.site_links.map((link) => link.label), ["LinkedIn"]);
});

test("failures wait twice as long each time, never past the normal recheck", () => {
  assert.equal(retryDelayMs(0, new Error("x")), day);
  assert.equal(retryDelayMs(3, new Error("x")), 8 * day);
  assert.equal(retryDelayMs(50, new Error("x")), 180 * day);
});
