// How companies' vendor lists changed over time; see lib/stack/history.ts.
//
//   npm run stack:history -- collect <history.jsonl> [--limit N] [--min-vendors N]
//     Reads archived copies of every indexed subprocessor page from the Wayback Machine into a JSONL file.
//     Read-only and resumable: pages already in the file are skipped. Slow by design: Wayback is asked
//     about once every 4 seconds, so a full run takes several hours. --min-vendors (default 8) is the
//     shortest list read; shorter lists are more often partial.
//   npm run stack:history -- load <history.jsonl> [--write]
//     Checks the copies, then replaces the stored history of those pages. Without --write it only reports.
//     Fills in missing table-row counts for copies whose vendor count dropped sharply, and saves them back to the file.
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";

import { closeDb, getDb, initializeDatabase, query, withTransaction } from "../lib/db";
import { bisectQuarters, historyMentions, isReliable, pageMarkdown, quarterly, tableRows, type Capture } from "../lib/stack/history";
import { getVendorCandidateRejectionReason, normalizeDomain, type VendorMention } from "../lib/vendor-intelligence";

type Page = { company_id: string; company: string; url: string };
type Vendor = { id: number; name: string };
type Copy = { timestamp: string; error: string } | { timestamp: string; bytes: number; tableRows?: number; vendors: Vendor[]; unmatched: string[] };
type Row = Page & { quarters: number; skipped?: string; current?: Vendor[]; snapshots: Copy[] };

const MAX_READS = 10; // archived copies read per page
const PAUSE_MS = 4000;
const RECENT = "20250701"; // a page first archived after this has too little history
const execFileAsync = promisify(execFile);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const readRows = (file: string): Row[] => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);

/**
 * Wayback fetch with polite pacing and retries on rate limits and gateway errors. Goes through curl:
 * Wayback answers Node's fetch with 429 while serving curl normally from the same address.
 */
async function wayback(url: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(PAUSE_MS);
    try {
      const { stdout } = await execFileAsync("curl", ["-sL", "--compressed", "--max-time", "60", "-A", "stack-history", "-w", "\n%{http_code}", url], { maxBuffer: 20_000_000 });
      const cut = stdout.lastIndexOf("\n");
      const status = Number(stdout.slice(cut + 1));
      if (status === 429 || status >= 500 || !status) { await sleep(60_000 * (attempt + 1)); continue; }
      return status === 200 ? stdout.slice(0, cut) : null;
    } catch { await sleep(5_000); }
  }
  return null;
}
const archived = (timestamp: string, url: string) => wayback(`https://web.archive.org/web/${timestamp}id_/${url}`);

/**
 * The database drops connections left idle through long Wayback backoffs, sometimes silently, so a query
 * on one can hang forever. Each try gets 30 seconds; a fresh connection from the pool works.
 */
async function retry<T>(run: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("database query timed out")), 30_000); });
    try { return await Promise.race([run(), timeout]); }
    catch (error) { if (attempt >= 3) throw error; console.warn(`retrying database query: ${(error as Error).message}`); await sleep(5_000); }
    finally { clearTimeout(timer); }
  }
}

const vendorIds = new Map<string, Vendor | null>();
/** Read-only match to the vendor the stack counts (through stack_merged_into). Vendors are never created here. */
async function matchVendor(mention: VendorMention) {
  const domain = mention.domain ? normalizeDomain(mention.domain) : null;
  const key = `${mention.normalizedName}|${domain ?? ""}`;
  if (!vendorIds.has(key)) {
    const [row] = await retry(() => query<Vendor>(`SELECT t.id::int AS id, COALESCE(t.stack_name, t.canonical_name) AS name
      FROM vendors v JOIN vendors t ON t.id = COALESCE(v.stack_merged_into, v.id)
      WHERE v.normalized_name = @name OR (@domain::text IS NOT NULL AND v.domain = @domain::text)
      ORDER BY (v.domain = @domain::text) IS TRUE DESC, v.id LIMIT 1`, { name: mention.normalizedName, domain }));
    vendorIds.set(key, row ?? null);
  }
  return vendorIds.get(key)!;
}

async function readCopy(capture: Capture, page: Page): Promise<Copy> {
  const html = await archived(capture.timestamp, capture.original);
  if (!html) return { timestamp: capture.timestamp, error: "fetch failed" };
  const markdown = pageMarkdown(html);
  const matched = new Map<number, string>(); const unmatched: string[] = [];
  for (const mention of historyMentions(markdown, page.url, page.company)) {
    const vendor = await matchVendor(mention);
    if (vendor) matched.set(vendor.id, vendor.name); else unmatched.push(mention.canonicalName);
  }
  return { timestamp: capture.timestamp, bytes: html.length, tableRows: tableRows(markdown), vendors: [...matched].map(([id, name]) => ({ id, name })), unmatched };
}
const listKey = (copy: Copy) => ("vendors" in copy ? [...copy.vendors.map((v) => v.id).sort((a, b) => a - b), ...[...copy.unmatched].sort()].join(",") : `error:${copy.timestamp}`);
const size = (copy: Copy) => ("vendors" in copy ? copy.vendors.length + copy.unmatched.length : 0);

async function collect(outFile: string, limit: number, minVendors: number) {
  // Every indexed subprocessor page with at least minVendors vendors.
  const pages = await retry(() => query<Page>(`SELECT e.company_id::text AS company_id, MIN(co.name) AS company, e.evidence_url AS url
    FROM stack_edges e JOIN companies co ON co.id = e.company_id WHERE e.kind = 'subprocessor' AND e.evidence_url LIKE 'http%'
    GROUP BY 1, 3 HAVING COUNT(DISTINCT e.vendor_id) >= @min ORDER BY COUNT(DISTINCT e.vendor_id) DESC`, { min: minVendors }));
  const done = new Set(readRows(outFile).map((row) => row.url));
  const todo = pages.filter((page) => !done.has(page.url)).slice(0, limit);
  console.log(`${pages.length} pages, ${done.size} already in ${outFile}, reading ${todo.length}`);
  for (const [index, page] of todo.entries()) {
    const bare = page.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const cdx = await wayback(`https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(bare)}&output=json&fl=timestamp,original&filter=statuscode:200&collapse=digest`);
    if (cdx === null) { console.log(`${index + 1}/${todo.length} ${page.company}: archive index unavailable, will retry next run`); continue; }
    const quarters = quarterly((JSON.parse(cdx || "[]") as string[][]).slice(1).map(([timestamp, original]) => ({ timestamp, original })));
    let row: Row;
    if (quarters.length < 2 || quarters[0].timestamp >= RECENT) {
      row = { ...page, quarters: quarters.length, skipped: "too little history", snapshots: [] };
    } else {
      const current = await retry(() => query<Vendor>(`SELECT DISTINCT v.id::int AS id, COALESCE(v.stack_name, v.canonical_name) AS name
        FROM stack_edges e JOIN vendors v ON v.id = e.vendor_id WHERE e.company_id = @company AND e.evidence_url = @url`, { company: page.company_id, url: page.url }));
      // A page with no list at either end (rendered by JavaScript, or not a list) is not worth bisecting.
      const read = (i: number) => readCopy(quarters[i], page);
      const results = await bisectQuarters(quarters.length, read, (a, b) => listKey(a) === listKey(b) || (size(a) < 3 && size(b) < 3), MAX_READS);
      row = { ...page, quarters: quarters.length, current, snapshots: [...results.entries()].sort(([a], [b]) => a - b).map(([, copy]) => copy) };
    }
    fs.appendFileSync(outFile, JSON.stringify(row) + "\n");
    const latest = row.snapshots.at(-1);
    console.log(`${index + 1}/${todo.length} ${page.company}: ${row.skipped ?? `${row.snapshots.length} of ${quarters.length} quarters read, latest ${latest ? size(latest) : 0} vendors (now ${row.current?.length ?? 0})`}`);
  }
}

/** A copy's list without names that are not vendors (rules added after it was read still apply). */
function cleaned(copy: Copy) {
  if (!("vendors" in copy)) return null;
  const keep = (name: string) => getVendorCandidateRejectionReason(name) === null;
  return { ...copy, vendors: copy.vendors.filter((vendor) => keep(vendor.name)), unmatched: copy.unmatched.filter(keep) };
}

async function loadHistory(file: string, write: boolean) {
  const rows = readRows(file);
  let backfilled = 0;
  // Copies read before table rows were counted: count them where it matters, on copies far below the page's latest list.
  for (const row of rows) {
    const lists = row.snapshots.map(cleaned).filter((copy) => copy !== null);
    const latest = lists.at(-1);
    if (!latest) continue;
    const suspects = lists.filter((copy) => copy.tableRows === undefined && (copy === latest || size(copy) < size(latest) / 2));
    if (suspects.length < 2 && suspects[0] === latest) continue;
    for (const copy of suspects) {
      const html = await archived(copy.timestamp, row.url);
      if (!html) continue;
      const original = row.snapshots.find((snapshot) => snapshot.timestamp === copy.timestamp) as Extract<Copy, { bytes: number }>;
      original.tableRows = tableRows(pageMarkdown(html));
      backfilled++;
    }
  }
  if (backfilled) {
    fs.writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
    console.log(`counted table rows on ${backfilled} copies and saved them to ${file}`);
  }

  const companies = new Set((await query<{ id: string }>(`SELECT id::text AS id FROM companies WHERE id = ANY(string_to_array(@ids, ',')::int[])`, { ids: [...new Set(rows.map((row) => row.company_id))].join(",") })).map((row) => row.id));
  let copies = 0, reliable = 0, pages = 0;
  const misread: string[] = [];
  for (const row of rows) {
    const lists = row.snapshots.map(cleaned).filter((copy) => copy !== null);
    if (!lists.length || !companies.has(row.company_id)) continue;
    pages++;
    const snapshots = lists.map((copy) => ({ ...copy, reliable: isReliable({ vendors: size(copy), tableRows: copy.tableRows ?? null }) }));
    copies += snapshots.length; reliable += snapshots.filter((copy) => copy.reliable).length;
    for (const copy of snapshots) if (!copy.reliable && size(copy) >= 3) misread.push(`${row.company} ${copy.timestamp.slice(0, 6)}: ${size(copy)} vendors from ${copy.tableRows} table rows`);
    if (!write) continue;
    await withTransaction(async (client) => {
      await query(`DELETE FROM stack_history_snapshots WHERE page_url = @url`, { url: row.url }, client);
      for (const copy of snapshots) {
        const [stored] = await query<{ id: string }>(`INSERT INTO stack_history_snapshots (company_id, page_url, captured_at, vendors, table_rows, reliable)
          VALUES (@company, @url, to_timestamp(@ts, 'YYYYMMDDHH24MISS'), @vendors, @rows, @reliable) RETURNING id`,
        { company: Number(row.company_id), url: row.url, ts: copy.timestamp, vendors: size(copy), rows: copy.tableRows ?? null, reliable: copy.reliable }, client);
        if (copy.vendors.length) {
          await query(`INSERT INTO stack_history_vendors (snapshot_id, vendor_id) SELECT @id, unnest(string_to_array(@vendors, ','))::bigint ON CONFLICT DO NOTHING`,
            { id: stored.id, vendors: copy.vendors.map((vendor) => vendor.id).join(",") }, client);
        }
      }
    });
  }
  console.log(`${pages} pages, ${copies} copies, ${reliable} reliable${write ? ", stored" : " (dry run: pass --write to store)"}`);
  if (misread.length) console.log(`tables the extractor misread, not counted:\n  ${misread.join("\n  ")}`);
}

async function main() {
  const [command, file] = process.argv.slice(2);
  if (!file || !["collect", "load"].includes(command)) throw new Error("usage: stack-history.ts collect|load <history.jsonl> [--limit N] [--min-vendors N] [--write]");
  getDb().on("error", (error) => console.warn(`idle database connection dropped: ${error.message}`));
  if (command === "collect") {
    const option = (name: string, fallback: number) => {
      const at = process.argv.indexOf(name);
      const value = at > 0 ? Number(process.argv[at + 1]) : fallback;
      if (!(value > 0)) throw new Error(`${name} needs a positive number`);
      return value;
    };
    await collect(file, option("--limit", Infinity), option("--min-vendors", 8));
  } else {
    const write = process.argv.includes("--write");
    if (write) await initializeDatabase();
    await loadHistory(file, write);
  }
  await closeDb();
}

main().catch((error) => { console.error(error); process.exit(1); });
