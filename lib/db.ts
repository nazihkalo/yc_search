import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

import { SCHEMA_SQL } from "../db/schema";
import { getEnv } from "./env";

type QueryValue = string | number | boolean | null | Date | Buffer;
type QueryParams = Record<string, QueryValue>;
type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

let dbInstance: Pool | null = null;
let initialized = false;
let pgvectorReady: boolean | null = null;

function compileNamedQuery(text: string, params: QueryParams) {
  const values: QueryValue[] = [];
  const compiled = text.replace(/@([a-zA-Z_][a-zA-Z0-9_]*)/g, (_match, key: string) => {
    if (!(key in params)) {
      throw new Error(`Missing SQL parameter: ${key}`);
    }
    values.push(params[key] ?? null);
    return `$${values.length}`;
  });

  return {
    text: compiled,
    values,
  };
}

function getRunner(client?: Queryable) {
  return client ?? getDb();
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: QueryParams = {},
  client?: Queryable,
) {
  const runner = getRunner(client);
  const compiled = compileNamedQuery(text, params);
  const result = await runner.query(compiled.text, compiled.values);
  return result.rows as T[];
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: QueryParams = {},
  client?: Queryable,
) {
  const rows = await query<T>(text, params, client);
  return rows[0] ?? null;
}

export async function execute(text: string, params: QueryParams = {}, client?: Queryable) {
  const runner = getRunner(client);
  const compiled = compileNamedQuery(text, params);
  const result = await runner.query(compiled.text, compiled.values);
  return result.rowCount ?? 0;
}

export function getDb(): Pool {
  if (dbInstance) {
    return dbInstance;
  }

  const env = getEnv();
  dbInstance = new Pool({
    connectionString: env.DATABASE_URL,
    max: 10,
  });

  return dbInstance;
}

export function hasDatabaseUrl() {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export async function initializeDatabase() {
  if (initialized) {
    return;
  }

  try {
    await applySchema(getDb());
  } catch (error) {
    throw new Error(formatDatabaseError(error));
  }
  initialized = true;
}

const SCHEMA_HASH = createHash("sha256").update(SCHEMA_SQL).digest("hex");
const SCHEMA_LOCK_KEY = "yc_search:schema";

async function appliedSchemaHash(db: Queryable) {
  try {
    const result = await db.query<{ schema_hash: string }>("SELECT schema_hash FROM schema_state WHERE id = 1");
    return result.rows[0]?.schema_hash ?? null;
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") return null; // schema_state does not exist yet
    throw error;
  }
}

// ALTER TABLE takes an ACCESS EXCLUSIVE lock even when the column already exists,
// so running SCHEMA_SQL on every start deadlocked a starting worker against
// running ones, which hold vendor_jobs and then read companies. A start that finds
// this schema's hash recorded runs no DDL. A changed schema is applied by one
// process at a time, and a deadlock against running workers is retried.
export async function applySchema(db: Pool) {
  if (await appliedSchemaHash(db) === SCHEMA_HASH) return;
  const client = await db.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext($1))", [SCHEMA_LOCK_KEY]);
    try {
      if (await appliedSchemaHash(client) === SCHEMA_HASH) return;
      // One multi-statement query runs as one transaction: the hash is recorded only with the DDL.
      const script = `${SCHEMA_SQL};
        CREATE TABLE IF NOT EXISTS schema_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          schema_hash TEXT NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        INSERT INTO schema_state (id, schema_hash) VALUES (1, '${SCHEMA_HASH}')
        ON CONFLICT (id) DO UPDATE SET schema_hash = EXCLUDED.schema_hash, applied_at = NOW();`;
      for (let attempt = 1; ; attempt += 1) {
        try {
          await client.query(script);
          break;
        } catch (error) {
          if ((error as { code?: string }).code !== "40P01" || attempt >= 5) throw error;
          await sleep(attempt * 1_000);
        }
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [SCHEMA_LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

function formatDatabaseError(error: unknown) {
  if (error instanceof AggregateError && error.errors.length > 0) {
    const details = error.errors
      .map((entry) => entry instanceof Error ? entry.message : String(entry))
      .filter(Boolean)
      .join("; ");
    return details || error.message || "Database connection failed";
  }

  if (error instanceof Error) {
    return error.message || "Database connection failed";
  }

  return String(error || "Database connection failed");
}

export async function isPgVectorReady() {
  if (pgvectorReady !== null) {
    return pgvectorReady;
  }

  const db = getDb();
  const result = await db.query<{ installed: boolean; embeddings_udt: string | null; queries_udt: string | null }>(`
    SELECT
      EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'vector') AS installed,
      (
        SELECT udt_name
        FROM information_schema.columns
        WHERE table_name = 'company_embeddings' AND column_name = 'vector'
        LIMIT 1
      ) AS embeddings_udt,
      (
        SELECT udt_name
        FROM information_schema.columns
        WHERE table_name = 'query_embeddings' AND column_name = 'vector'
        LIMIT 1
      ) AS queries_udt
  `);

  const row = result.rows[0];
  pgvectorReady = Boolean(row?.installed) && row?.embeddings_udt === "vector" && row?.queries_udt === "vector";
  console.info("[pgvector] ready=%s installed=%s embeddings_udt=%s queries_udt=%s", pgvectorReady, row?.installed, row?.embeddings_udt, row?.queries_udt);
  return pgvectorReady;
}

export async function withTransaction<T>(callback: (client: PoolClient) => Promise<T>) {
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function withConnection<T>(callback: (client: PoolClient) => Promise<T>) {
  const client = await getDb().connect();
  try {
    return await callback(client);
  } finally {
    client.release();
  }
}

export async function tryAdvisoryLock(lockKey: string, client: PoolClient) {
  const row = await queryOne<{ locked: boolean }>(
    "SELECT pg_try_advisory_lock(hashtext(@lockKey)) AS locked",
    { lockKey },
    client,
  );
  return Boolean(row?.locked);
}

export async function advisoryUnlock(lockKey: string, client: PoolClient) {
  await execute("SELECT pg_advisory_unlock(hashtext(@lockKey))", { lockKey }, client);
}

export async function closeDb() {
  if (!dbInstance) {
    return;
  }

  await dbInstance.end();
  dbInstance = null;
  initialized = false;
  pgvectorReady = null;
}

export function parseJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }

  if (typeof value !== "string") {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}
