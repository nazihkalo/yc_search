// Adds companies that exactly one vendor publishes as a customer, after checking each site.
// Usage: npx tsx scripts/promote-single-vendor-customers.ts [--apply] [--limit=N] [--concurrency=25] [--report=path.json]
// Without --apply nothing is written: it prints what would be added and why the rest were left out.
// Safe to repeat: persistList skips a company whose domain or name is already indexed.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

import { companyDomain, normalizedName } from "../lib/company-discovery/extract";
import { persistList } from "../lib/company-discovery/store";
import { closeDb, execute, query } from "../lib/db";
import { checkSite, isDomainSlug, nameFromTitle, selectSingleVendorCustomers, type Candidate, type HeldEvidence, type SiteCheck } from "../lib/stack/promote-single";

export const SINGLE_VENDOR_SOURCE = "vendor-stories:single-vendor-customers";
const LIST_TITLE = "Companies named in one vendor's customer stories";
const BATCH = 500;

const arg = (name: string) => process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>, onDone?: (done: number) => void) {
  const out = new Array<R>(items.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const index = next++; out[index] = await fn(items[index]); onDone?.(++done); }
  }));
  return out;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const limit = Number(arg("limit") ?? Infinity);
  const concurrency = Number(arg("concurrency") ?? 25);
  const report = arg("report");

  const rows = await query<HeldEvidence>(`SELECT e.customer_name, e.customer_domain, e.vendor_id::text AS vendor_id, COALESCE(p.name, v.canonical_name) AS vendor
    FROM stack_customer_evidence e LEFT JOIN stack_providers p ON p.vendor_id = e.vendor_id LEFT JOIN vendors v ON v.id = e.vendor_id
    WHERE e.resolution = 'not_indexed' AND e.customer_domain IS NOT NULL`);
  const companies = await query<{ name: string; website: string | null }>("SELECT name, website FROM companies");
  const knownDomains = new Set(companies.map((row) => companyDomain(row.website)).filter((domain): domain is string => Boolean(domain)));
  const knownNames = new Set(companies.map((row) => normalizedName(row.name)));
  const { picked, skipped } = selectSingleVendorCustomers(rows, knownDomains, knownNames);
  const candidates = picked.slice(0, limit);
  console.log(`held domains ${new Set(rows.map((row) => row.customer_domain)).size}, candidates ${picked.length}`, skipped);

  const started = Date.now();
  const checks = await mapLimit(candidates, concurrency, (candidate) => checkSite(candidate.domain), (done) => {
    if (done % 500 === 0) console.log(`checked ${done}/${candidates.length} (${Math.round((Date.now() - started) / 1000)}s)`);
  });
  const siteCounts: Record<SiteCheck["status"], number> = { live: 0, blocked: 0, dead: 0, parked: 0, moved: 0, error: 0 };
  const accepted: Array<Candidate & { renamed: boolean }> = [];
  candidates.forEach((candidate, index) => {
    const check = checks[index];
    siteCounts[check.status]++;
    if (check.status !== "live" && check.status !== "blocked") return;
    const better = isDomainSlug(candidate.name, candidate.domain) ? nameFromTitle(check.title, candidate.domain) : null;
    accepted.push({ ...candidate, name: better ?? candidate.name, renamed: Boolean(better) });
  });
  const slugs = accepted.filter((item) => isDomainSlug(item.name, item.domain)).length;
  console.log("site checks", siteCounts);
  console.log(`would add ${accepted.length} (renamed from homepage title ${accepted.filter((item) => item.renamed).length}, still named by domain ${slugs})`);
  if (report) fs.writeFileSync(report, JSON.stringify(candidates.map((candidate, index) => ({ ...candidate, ...checks[index] })), null, 1));
  if (!apply) { console.log("dry run: nothing written (pass --apply to insert)"); return; }

  await execute("INSERT INTO company_list_sources(url, publisher, kind, discovered_from, status) VALUES (@url, 'vendor_stories', 'list', 'stack-intel', 'ok') ON CONFLICT DO NOTHING", { url: SINGLE_VENDOR_SOURCE });
  let inserted = 0;
  for (let start = 0; start < accepted.length; start += BATCH) {
    const members = accepted.slice(start, start + BATCH).map((item) => ({
      name: item.name, rank: null, website: `https://${item.domain}`, profile_url: null,
      evidence: `Published as a customer by ${item.vendor ?? "one vendor"}; site checked live`,
    }));
    const saved = await persistList(SINGLE_VENDOR_SOURCE, JSON.stringify(members), { is_company_list: true, title: LIST_TITLE, year: null, region: null, members }, "vendor_stories");
    inserted += saved.inserted;
    console.log(`batch ${start / BATCH + 1}: inserted ${saved.inserted} (total ${inserted})`);
  }
  console.log(`inserted ${inserted}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
}
