// A person's decisions about which vendors are the same entity. They always
// win over the rules in lib/stack/merge.ts, and each one is applied at once.
//
//   npm run stack:entity -- list
//   npm run stack:entity -- merge "Linear Orbit" "Linear" [--relation=same|subsidiary|product_of] [--note="legal name"]
//   npm run stack:entity -- split "Sigma AI Group LLC" [--note="a different company"]
//   npm run stack:entity -- rules "Sigma AI Group LLC"      # hand the vendor back to the rules
//
// A vendor is given by its exact name or its id.
import { closeDb, initializeDatabase, query } from "../lib/db";
import { overrideVendor, type Relation } from "../lib/stack/merge";

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
  const [command, vendor, into] = args.filter((arg) => !arg.startsWith("--"));
  await initializeDatabase();
  if (command === "list") {
    const rows = await query<{ method: string; relation: string; n: number }>("SELECT method, relation, COUNT(*)::int AS n FROM stack_entity_links GROUP BY 1, 2 ORDER BY 1, 2");
    for (const row of rows) console.log(`${row.method} (${row.relation}): ${row.n}`);
    const manual = await query<{ vendor: string; target: string | null; relation: string; note: string | null }>(`SELECT v.canonical_name AS vendor, t.canonical_name AS target, l.relation, l.note
      FROM stack_entity_links l JOIN vendors v ON v.id = l.vendor_id LEFT JOIN vendors t ON t.id = l.target_id WHERE l.method = 'manual' ORDER BY 1`);
    for (const row of manual) console.log(`manual: ${row.vendor} ${row.target ? `=> ${row.target} (${row.relation})` : "stays on its own"}${row.note ? ` — ${row.note}` : ""}`);
    return;
  }
  const relation = (flag("relation") ?? "same") as Relation;
  if (!vendor || !["merge", "split", "rules"].includes(command) || (command === "merge" && !into) || !["same", "subsidiary", "product_of"].includes(relation)) {
    throw new Error('Usage: stack:entity -- list | merge "<vendor>" "<into>" [--relation=same|subsidiary|product_of] [--note=...] | split "<vendor>" | rules "<vendor>"');
  }
  const result = await overrideVendor(vendor, command === "merge" ? into : command === "split" ? null : "rules", relation, flag("note"));
  console.log(`${result.vendor.name}: ${command === "merge" ? `now counts under ${into}` : command === "split" ? "now stays on its own" : "handed back to the rules"}. ${result.merged} vendors folded, ${result.changed} changed.`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(() => closeDb());
