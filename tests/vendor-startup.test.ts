import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { closeDb, initializeDatabase } from "../lib/db";

// Each worker replica runs initializeDatabase() when it starts, while the other
// replicas (and, during a deploy, the old deployment) are already claiming jobs.
const testUrl = process.env.VENDOR_TEST_DATABASE_URL;
const schema = `vendor_startup_${process.pid}_${Date.now()}`;
let admin: Pool;
let scopedUrl: string;
let scoped: Pool;

before(async () => {
  if (!testUrl || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(testUrl).hostname)) {
    throw new Error("Set VENDOR_TEST_DATABASE_URL to a disposable local Postgres database");
  }
  admin = new Pool({ connectionString: testUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(testUrl);
  url.searchParams.set("options", `-csearch_path=${schema}`);
  scopedUrl = url.href;
  process.env.DATABASE_URL = scopedUrl;
  scoped = new Pool({ connectionString: scopedUrl });
});

after(async () => {
  await closeDb();
  if (scoped) await scoped.end();
  if (admin) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); }
});

test("a worker starting while another claims jobs does not deadlock on the schema", async () => {
  await initializeDatabase();
  await closeDb(); // a new process: initializeDatabase runs again

  const running = await scoped.connect();
  try {
    // A claim writes vendor_jobs, then reads companies, in one transaction.
    await running.query("BEGIN");
    await running.query("UPDATE vendor_jobs SET status = status");
    const starting = initializeDatabase();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await running.query("SELECT COUNT(*) FROM companies");
    await running.query("COMMIT");
    await starting;
  } finally {
    running.release();
  }
});

test("a changed schema is applied on the next start", async () => {
  await initializeDatabase();
  await closeDb();
  await scoped.query("ALTER TABLE companies DROP COLUMN funding");
  await scoped.query("UPDATE schema_state SET schema_hash = 'an older schema'");

  await initializeDatabase();

  const { rows } = await scoped.query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'companies' AND column_name = 'funding'",
    [schema],
  );
  assert.equal(rows.length, 1);
  await closeDb();
});

test("processes starting together on an empty database each finish setting it up", async () => {
  const fresh = `${schema}_fresh`;
  await admin.query(`CREATE SCHEMA ${fresh}`);
  const url = new URL(testUrl!);
  url.searchParams.set("options", `-csearch_path=${fresh}`);
  const { applySchema } = await import("../lib/db");
  const pools = Array.from({ length: 4 }, () => new Pool({ connectionString: url.href, max: 2 }));
  try {
    await Promise.all(pools.map((pool) => applySchema(pool)));
    const { rows } = await pools[0].query("SELECT COUNT(*)::int AS n FROM schema_state");
    assert.equal(rows[0].n, 1);
  } finally {
    await Promise.all(pools.map((pool) => pool.end()));
    await admin.query(`DROP SCHEMA IF EXISTS ${fresh} CASCADE`);
  }
});
