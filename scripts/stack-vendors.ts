import { closeDb, execute, initializeDatabase, query } from "../lib/db";
import { addVendor, discoverVendors } from "../lib/stack/jobs";
import { syncProviders } from "../lib/stack/ingest-customers";
import { STACK_CATEGORIES } from "../lib/stack/providers";

// Manage the vendor registry without a deploy.
//   npm run stack:vendors -- add --name=Acme --domain=acme.dev [--category=observability] [--url=https://acme.dev/customers --prefix=/customers/]
//   npm run stack:vendors -- set --domain=acme.dev [--category=observability] [--status=paused|active]
//   npm run stack:vendors -- list [--pending]        --pending: vendors waiting on a category or a customer page
//   npm run stack:vendors -- discover                 queue vendors that trust pages name but we do not crawl
//   npm run stack:vendors -- categories
async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const value = (name: string) => rest.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (command === "categories") { for (const category of STACK_CATEGORIES) console.log(`${category.id.padEnd(46)}${category.label}`); return; }
  await initializeDatabase();
  await syncProviders();
  if (command === "add") {
    const name = value("name"), domain = value("domain");
    if (!name || !domain) throw new Error("add needs --name and --domain");
    const id = await addVendor({ name, domain, category: value("category") ?? null, origin: "manual", customersUrl: value("url"), casePrefix: value("prefix") });
    console.log(JSON.stringify({ added: name, vendorId: id, next: value("url") ? "queued for crawling" : "queued to find its customer page" }));
  } else if (command === "set") {
    const domain = value("domain"), category = value("category"), status = value("status");
    if (!domain || (!category && !status)) throw new Error("set needs --domain and --category or --status");
    if (category && !STACK_CATEGORIES.some((item) => item.id === category)) throw new Error(`Unknown category ${category}; run: npm run stack:vendors -- categories`);
    if (status && !["active", "paused"].includes(status)) throw new Error("Status must be active or paused");
    const changed = await execute("UPDATE stack_providers SET category = COALESCE(@category, category), status = COALESCE(@status, status) WHERE domain = @domain", { domain, category: category ?? null, status: status ?? null });
    if (!changed) throw new Error(`No vendor with domain ${domain}`);
    if (category) await execute("UPDATE vendors v SET stack_category = @category FROM stack_providers p WHERE p.vendor_id = v.id AND p.domain = @domain", { category, domain });
    console.log(JSON.stringify({ updated: domain, category, status }));
  } else if (command === "discover") {
    console.log(JSON.stringify({ queued: await discoverVendors() }));
  } else if (command === "list") {
    const rows = await query(`SELECT p.name, p.domain, p.category, p.status, p.origin, p.customers_url, r.status AS last_run, r.case_studies, r.logos
      FROM stack_providers p LEFT JOIN stack_provider_runs r ON r.vendor_id = p.vendor_id
      WHERE NOT @pending OR p.origin <> 'seed' AND (p.category IS NULL OR p.customers_url IS NULL) ORDER BY p.origin, p.name`, { pending: rest.includes("--pending") });
    console.table(rows);
  } else throw new Error("Use one of: add, set, list, discover, categories");
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(closeDb);
