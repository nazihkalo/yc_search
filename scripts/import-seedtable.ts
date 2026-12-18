// Import a scored Seedtable tier file (from the site-check + scoring pass) as source_kind "seedtable".
// Usage: npx tsx scripts/import-seedtable.ts <tier.csv> [--dry-run]
// Idempotent: a company is skipped if its domain or normalized name already exists.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

import { companyDomain, normalizedName } from "../lib/company-discovery/extract";
import { closeDb, initializeDatabase, query, withTransaction } from "../lib/db";
import { sha256 } from "../lib/hash";

export const SEEDTABLE_SOURCE = { kind: "seedtable", listName: "Seedtable", year: 2026 } as const;
const BATCH = 500;

export type SeedtableRow = Record<string, string>;

export function parseCsv(text: string): SeedtableRow[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head = [], ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

export type PlannedCompany = {
  name: string; website: string; domain: string; rank: number; sourceUrl: string;
  locations: string | null; regions: string[]; tags: string[]; searchText: string; hash: string;
};

const websiteOf = (row: SeedtableRow) => /^https?:\/\//i.test(row.website) ? row.website.trim() : `https://${row.website.trim()}`;

/**
 * Pick rows to insert: valid domain, not already known by domain or name.
 * A domain several rows share is usually an acquirer's site, so all of those rows are skipped.
 */
export function planImport(rows: SeedtableRow[], knownDomains: Set<string>, knownNames: Set<string>) {
  const plan: PlannedCompany[] = [];
  const skipped = { no_domain: 0, shared_domain: 0, domain_exists: 0, name_exists: 0 };
  const domains = new Set(knownDomains), names = new Set(knownNames);
  const perDomain = new Map<string, number>();
  for (const row of rows) { const d = companyDomain(websiteOf(row)); if (d) perDomain.set(d, (perDomain.get(d) ?? 0) + 1); }
  rows.forEach((row, index) => {
    const website = websiteOf(row);
    const domain = companyDomain(website);
    const name = row.name.trim();
    const key = normalizedName(name);
    if (!domain || !name) { skipped.no_domain++; return; }
    if (domains.has(domain)) { skipped.domain_exists++; return; }
    if ((perDomain.get(domain) ?? 0) > 1) { skipped.shared_domain++; return; }
    if (key && names.has(key)) { skipped.name_exists++; return; }
    domains.add(domain); if (key) names.add(key);
    const locations = [row.city, row.country].filter(Boolean).join(", ") || null;
    plan.push({
      name, website, domain, rank: index + 1, sourceUrl: row.seedtable_url, locations,
      regions: row.country ? [row.country] : [],
      tags: ["Seedtable", ...(row.tier ? [`Seedtable tier ${row.tier}`] : [])],
      searchText: [name, domain, row.title, locations, SEEDTABLE_SOURCE.listName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim(),
      hash: sha256(`seedtable:${row.seedtable_id}:${name}:${domain}`),
    });
  });
  return { plan, skipped };
}

export async function importSeedtable(rows: SeedtableRow[], { dryRun = false } = {}) {
  await initializeDatabase();
  const existing = await query<{ name: string; website: string | null }>("SELECT name, website FROM companies");
  const knownDomains = new Set(existing.map((r) => companyDomain(r.website)).filter((d): d is string => !!d));
  const knownNames = new Set(existing.map((r) => normalizedName(r.name)).filter(Boolean));
  const { plan, skipped } = planImport(rows, knownDomains, knownNames);
  if (dryRun) return { rows: rows.length, toInsert: plan.length, inserted: 0, skipped };

  let inserted = 0;
  for (let start = 0; start < plan.length; start += BATCH) {
    await withTransaction(async (client) => {
      for (const c of plan.slice(start, start + BATCH)) {
        for (let attempt = 0; ; attempt++) {
          if (attempt >= 100) throw new Error(`Could not allocate company ID for ${c.domain}`);
          const id = Number((await client.query("SELECT nextval('discovered_company_id_seq') AS id")).rows[0].id);
          const result = await client.query(`INSERT INTO companies
            (id, name, slug, website, all_locations, tags, regions, source_kind, source_url, source_list_name, source_year, source_rank,
             search_text, company_hash, needs_scrape, needs_website_scrape, needs_yc_profile_scrape, needs_vendor_enrichment, needs_embed)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1,1,0,1,1) ON CONFLICT (id) DO NOTHING`,
          [id, c.name, `seedtable-${c.domain}`, c.website, c.locations, JSON.stringify(c.tags), JSON.stringify(c.regions),
            SEEDTABLE_SOURCE.kind, c.sourceUrl, SEEDTABLE_SOURCE.listName, SEEDTABLE_SOURCE.year, c.rank, c.searchText, c.hash]);
          if (result.rowCount) break;
        }
        inserted++;
      }
    });
    console.log(`inserted ${inserted}/${plan.length}`);
  }
  return { rows: rows.length, toInsert: plan.length, inserted, skipped };
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: tsx scripts/import-seedtable.ts <tier.csv> [--dry-run]");
  const rows = parseCsv(fs.readFileSync(file, "utf8"));
  console.log(JSON.stringify(await importSeedtable(rows, { dryRun: process.argv.includes("--dry-run") }), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
}
