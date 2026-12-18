// A person's decisions about which vendors are the same entity. They always
// win over the rules in lib/stack/merge.ts, and each one is applied at once.
//
//   npm run stack:entity -- list
//   npm run stack:entity -- review [--limit=40]             # what the rules could not decide, with the command for each
//   npm run stack:entity -- merge "Linear Orbit" "Linear" [--relation=same|subsidiary|product_of] [--note="legal name"]
//   npm run stack:entity -- split "Sigma AI Group LLC" [--note="a different company"]
//   npm run stack:entity -- rules "Sigma AI Group LLC"      # hand the vendor back to the rules
//
// The same for companies, with --company (relations: same, acquired):
//   npm run stack:entity -- merge "Visly" "Figma" --company --relation=acquired
//   npm run stack:entity -- split "Visly" --company
//
// A vendor is given by its exact name or its id; a company by its name, page address or id.
import { closeDb, initializeDatabase, query } from "../lib/db";
import { overrideCompany, reviewQueue, type CompanyRelation } from "../lib/stack/identity";
import { overrideVendor, type Relation } from "../lib/stack/merge";

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
  const [command, vendor, into] = args.filter((arg) => !arg.startsWith("--"));
  const company = args.includes("--company");
  await initializeDatabase();
  if (command === "list") {
    const rows = await query<{ method: string; relation: string; n: number }>("SELECT method, relation, COUNT(*)::int AS n FROM stack_entity_links GROUP BY 1, 2 ORDER BY 1, 2");
    for (const row of rows) console.log(`${row.method} (${row.relation}): ${row.n}`);
    const manual = await query<{ vendor: string; target: string | null; relation: string; note: string | null }>(`SELECT v.canonical_name AS vendor, t.canonical_name AS target, l.relation, l.note
      FROM stack_entity_links l JOIN vendors v ON v.id = l.vendor_id LEFT JOIN vendors t ON t.id = l.target_id WHERE l.method = 'manual' ORDER BY 1`);
    for (const row of manual) console.log(`manual: ${row.vendor} ${row.target ? `=> ${row.target} (${row.relation})` : "stays on its own"}${row.note ? ` — ${row.note}` : ""}`);
    const companies = await query<{ company: string; target: string | null; relation: string; method: string; evidence: string | null }>(`SELECT c.name AS company, t.name AS target, l.relation, l.method, l.evidence
      FROM stack_company_links l JOIN companies c ON c.id = l.company_id LEFT JOIN companies t ON t.id = l.target_id ORDER BY l.method, 1`);
    for (const row of companies) console.log(`company (${row.method}): ${row.company} ${row.target ? `=> ${row.target} (${row.relation})` : "stays on its own"}${row.evidence ? ` — ${row.evidence}` : ""}`);
    return;
  }
  if (command === "review") {
    const items = await reviewQueue(Number(flag("limit")) || 40);
    const titles = { look_alike: "Look-alike names a brand's site did not confirm", moved_company: "Companies whose site now lands elsewhere", shared_domain: "Different companies at one domain", weak_merge: "Merges made on one page's say-so" };
    for (const kind of ["look_alike", "moved_company", "shared_domain", "weak_merge"] as const) {
      const group = items.filter((item) => item.kind === kind);
      console.log(`\n${titles[kind]} (${group.length})`);
      for (const item of group) console.log(`  ${item.subject}${item.other ? `  ?  ${item.other}` : ""}  [${item.weight}]  ${item.evidence ?? ""}\n      yes: ${item.accept}${item.reject ? `    no: ${item.reject}` : ""}`);
    }
    return;
  }
  const relation = (flag("relation") ?? "same") as Relation | CompanyRelation;
  if (!vendor || !["merge", "split", "rules"].includes(command) || (command === "merge" && !into) || !(company ? ["same", "acquired"] : ["same", "subsidiary", "product_of"]).includes(relation)) {
    throw new Error('Usage: stack:entity -- list | merge "<name>" "<into>" [--relation=...] [--note=...] | split "<name>" | rules "<name>"; add --company for companies');
  }
  const target = command === "merge" ? into : command === "split" ? null : "rules";
  const said = command === "merge" ? `now counts under ${into}` : command === "split" ? "now stays on its own" : "handed back to the rules";
  if (company) {
    const result = await overrideCompany(vendor, target, relation as CompanyRelation, flag("note"));
    console.log(`${result.company.name}: ${said}. ${result.linked} companies linked, ${result.changed} changed.`);
    return;
  }
  const result = await overrideVendor(vendor, target, relation as Relation, flag("note"));
  console.log(`${result.vendor.name}: ${said}. ${result.merged} vendors folded, ${result.changed} changed.`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => closeDb());
