import { execute, query, queryOne } from "../db";
import { CORRECTIONS_SCHEMA } from "./schema";

// What readers say is wrong with a page. Nothing here changes the graph: a person reads each one with `npm run stack:corrections`.

export const CORRECTION_REASONS = { outdated: "No longer uses a tool", missing: "A tool is missing", wrong: "Wrong company or tool", other: "Something else" } as const;
export type CorrectionReason = keyof typeof CORRECTION_REASONS;
export type Correction = { kind: "company" | "vendor"; entityId: number; reason: CorrectionReason; message: string; sourceUrl: string | null };

export const MESSAGE_MAX = 1000;
/** Accepted from everyone together in a day, so a flood cannot fill the database. */
export const DAILY_LIMIT = 200;

/** A correction from an untrusted request body, or what is wrong with it. */
export function readCorrection(body: unknown): Correction | { error: string } {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const entityId = input.entityId;
  if ((input.kind !== "company" && input.kind !== "vendor") || typeof entityId !== "number" || !Number.isInteger(entityId) || entityId === 0 || Math.abs(entityId) > 2_147_483_647) return { error: "Unknown page" };
  if (typeof input.reason !== "string" || !Object.hasOwn(CORRECTION_REASONS, input.reason)) return { error: "Choose what is wrong" };
  const message = typeof input.message === "string" ? input.message.replace(/\u0000/g, "").trim() : "";
  if (message.length < 5) return { error: "Add a few words about what is wrong" };
  if (message.length > MESSAGE_MAX) return { error: `Keep it under ${MESSAGE_MAX.toLocaleString("en-US")} characters` };
  const source = typeof input.sourceUrl === "string" ? input.sourceUrl.trim() : "";
  if (source) {
    let ok = source.length <= 500;
    try { ok &&= /^https?:$/.test(new URL(source).protocol); } catch { ok = false; }
    if (!ok) return { error: "The source must be a web address starting with https://" };
  }
  return { kind: input.kind, entityId, reason: input.reason as CorrectionReason, message, sourceUrl: source || null };
}

let ensured: Promise<void> | null = null;
/** The site does not run migrations, so it creates this one table if the worker has not yet. */
export function ensureCorrectionsTable() {
  ensured ??= execute(CORRECTIONS_SCHEMA).then(() => undefined, (error) => { ensured = null; if (!/already exists/i.test(String(error))) throw error; });
  return ensured;
}

/** Stores one correction. "full" once the day's limit is reached, "unknown" when the page's subject does not exist. */
export async function saveCorrection(item: Correction): Promise<"saved" | "full" | "unknown"> {
  await ensureCorrectionsTable();
  const known = await queryOne(item.kind === "company" ? "SELECT 1 AS ok FROM companies WHERE id = @id" : "SELECT 1 AS ok FROM vendors WHERE id = @id", { id: item.entityId });
  if (!known) return "unknown";
  const saved = await execute(`INSERT INTO stack_corrections (kind, entity_id, reason, message, source_url)
    SELECT @kind, @id::bigint, @reason, @message, @source WHERE (SELECT COUNT(*) FROM stack_corrections WHERE created_at > NOW() - INTERVAL '1 day') < @limit::int
    ON CONFLICT DO NOTHING`, { kind: item.kind, id: item.entityId, reason: item.reason, message: item.message, source: item.sourceUrl, limit: DAILY_LIMIT });
  if (saved) return "saved";
  // The same words about the same page are kept once.
  return (await queryOne("SELECT 1 AS ok FROM stack_corrections WHERE kind = @kind AND entity_id = @id AND MD5(message) = MD5(@message)", { kind: item.kind, id: item.entityId, message: item.message })) ? "saved" : "full";
}

export type CorrectionRow = { id: string; kind: string; entity_id: string; name: string | null; reason: CorrectionReason; message: string; source_url: string | null; status: string; created_at: Date };
export async function listCorrections(status = "open") {
  await ensureCorrectionsTable();
  return query<CorrectionRow>(`SELECT r.id, r.kind, r.entity_id, COALESCE(c.name, v.stack_name, v.canonical_name) AS name, r.reason, r.message, r.source_url, r.status, r.created_at
    FROM stack_corrections r LEFT JOIN companies c ON r.kind = 'company' AND c.id = r.entity_id LEFT JOIN vendors v ON r.kind = 'vendor' AND v.id = r.entity_id
    WHERE r.status = @status ORDER BY r.created_at`, { status });
}
export async function closeCorrection(id: number, status: "accepted" | "rejected") {
  await ensureCorrectionsTable();
  return execute("UPDATE stack_corrections SET status = @status, closed_at = NOW() WHERE id = @id::bigint AND status = 'open'", { id, status });
}
