// Settles customers held only because a company of the same name is already indexed.
// Usage: npx tsx scripts/resolve-name-clashes.ts [--apply] [--min-vendors=2] [--concurrency=20] [--report=path.json]
// Checks both sites. The same business gets the customer's domain as an alias, so its
// evidence links to the indexed company; a different business is added as a new company.
// Without --apply nothing is written. Safe to repeat.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

import { companyDomain, normalizedName } from "../lib/company-discovery/extract";
import { persistList } from "../lib/company-discovery/store";
import { closeDb, execute, query } from "../lib/db";
import { PROMOTED_SOURCE, resolveEvidence } from "../lib/stack/ingest-customers";
import { decideClash, findClashes, type ClashDecision, type HeldCustomer, type Rival } from "../lib/stack/name-clashes";
import { checkSite, isInstitution, type SiteCheck } from "../lib/stack/promote-single";
import { SINGLE_VENDOR_SOURCE } from "./promote-single-vendor-customers";

const arg = (name: string) => process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];

async function main() {
  const apply = process.argv.includes("--apply");
  const minimumVendors = Number(arg("min-vendors") ?? 2);
  const concurrency = Number(arg("concurrency") ?? 20);
  const report = arg("report");

  const rows = await query<{ domain: string; name: string; vendors: number }>(`SELECT customer_domain AS domain,
      mode() WITHIN GROUP (ORDER BY customer_name) AS name, COUNT(DISTINCT vendor_id)::int AS vendors
    FROM stack_customer_evidence WHERE resolution = 'not_indexed' AND customer_domain IS NOT NULL
    GROUP BY customer_domain HAVING COUNT(DISTINCT vendor_id) >= @minimum`, { minimum: minimumVendors });
  const held: HeldCustomer[] = rows.filter((row) => companyDomain(`https://${row.domain}`) === row.domain && !isInstitution(row.domain));
  const companies = await query<Rival>("SELECT id, name, website, status FROM companies");
  const clashes = findClashes(held, companies);
  console.log(`held customers named by ${minimumVendors}+ vendors: ${held.length}, held by a name clash: ${clashes.length}`);

  const domains = [...new Set(clashes.flatMap(({ customer, rivals }) => [customer.domain, ...rivals.map((rival) => companyDomain(rival.website)).filter((domain): domain is string => Boolean(domain))]))];
  const sites = new Map<string, SiteCheck>();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, domains.length) }, async () => {
    while (next < domains.length) { const domain = domains[next++]; sites.set(domain, await checkSite(domain)); }
  }));

  const decided = clashes.map(({ customer, rivals }) => ({ customer, rivals, decision: decideClash(customer, sites.get(customer.domain), rivals, sites) }));
  const count = (action: ClashDecision["action"]) => decided.filter((item) => item.decision.action === action);
  console.log(`alias ${count("alias").length}, add ${count("add").length}, hold ${count("hold").length}`);
  for (const item of decided.slice(0, 40)) console.log(`${item.decision.action.padEnd(5)} ${item.customer.name} (${item.customer.domain}, ${item.customer.vendors} vendors): ${item.decision.reason}`);
  if (report) fs.writeFileSync(report, JSON.stringify(decided.map((item) => ({ ...item, site: sites.get(item.customer.domain) })), null, 1));
  if (!apply) { console.log("dry run: nothing written (pass --apply to write)"); return; }

  for (const { customer, decision } of count("alias")) {
    if (decision.action !== "alias") continue;
    await execute(`INSERT INTO stack_company_domains (domain, company_id, method, evidence) VALUES (@domain, @company, 'site_check', @evidence)
      ON CONFLICT (domain) DO NOTHING`, { domain: customer.domain, company: decision.companyId, evidence: decision.reason });
  }
  const additions = count("add").map(({ customer, decision }) => ({ customer, reason: decision.reason }));
  for (const [source, title, group] of [
    [PROMOTED_SOURCE, "Companies named in vendor customer stories", additions.filter((item) => item.customer.vendors >= 2)],
    [SINGLE_VENDOR_SOURCE, "Companies named in one vendor's customer stories", additions.filter((item) => item.customer.vendors < 2)],
  ] as const) {
    if (!group.length) continue;
    await execute("INSERT INTO company_list_sources(url, publisher, kind, discovered_from, status) VALUES (@url, 'vendor_stories', 'list', 'stack-intel', 'ok') ON CONFLICT DO NOTHING", { url: source });
    const members = group.map(({ customer, reason }) => ({ name: customer.name, rank: null, website: `https://${customer.domain}`, profile_url: null,
      evidence: `Published as a customer by ${customer.vendors} vendor${customer.vendors === 1 ? "" : "s"}; ${reason}` }));
    const saved = await persistList(source, JSON.stringify(members), { is_company_list: true, title, year: null, region: null, members }, "vendor_stories",
      { distinctNames: new Set(group.map(({ customer }) => normalizedName(customer.name))) });
    console.log(`${title}: inserted ${saved.inserted}`);
  }
  const relinked = await resolveEvidence();
  console.log(`aliases recorded ${count("alias").length}; evidence relinked ${relinked.changed}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeDb);
}
