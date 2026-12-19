import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCsv, planImport } from "../scripts/import-seedtable";

const csv = [
  "name,website,city,country,seedtable_url,seedtable_id,title,tier",
  '"Acme, Inc.",https://www.acme.io/,Berlin,Germany,https://seedtable.com/companies/acme,a1,"Acme ""rockets""",A',
  "Known Domain,https://known.com,,,https://seedtable.com/companies/k,k1,,A",
  "Existing Name Co,https://fresh.dev,,,https://seedtable.com/companies/e,e1,,A",
  "Acme Again,https://app.acme.io,,,https://seedtable.com/companies/a2,a2,,A",
  "No Site,linkedin.com/company/nosite,,,https://seedtable.com/companies/n,n1,,A",
  "Beta,beta.co.uk,,United Kingdom,https://seedtable.com/companies/b,b1,,A",
].join("\n");

test("parseCsv handles quoted commas and escaped quotes", () => {
  const rows = parseCsv(csv);
  assert.equal(rows.length, 6);
  assert.equal(rows[0].name, "Acme, Inc.");
  assert.equal(rows[0].title, 'Acme "rockets"');
});

test("planImport skips known domains, known names, shared domains and social links", () => {
  const { plan, skipped } = planImport(parseCsv(csv), new Set(["known.com"]), new Set(["existingnameco"]));
  assert.deepEqual(plan.map((c) => c.domain), ["beta.co.uk"]);
  assert.deepEqual(skipped, { no_domain: 1, shared_domain: 2, domain_exists: 1, name_exists: 1 });
  assert.equal(plan[0].rank, 6);
  assert.equal(plan[0].website, "https://beta.co.uk");
  assert.deepEqual(plan[0].regions, ["United Kingdom"]);
});

test("planImport fills locations and tier tags", () => {
  const { plan } = planImport(parseCsv(csv.split("\n").slice(0, 2).join("\n")), new Set(), new Set());
  assert.equal(plan[0].locations, "Berlin, Germany");
  assert.deepEqual(plan[0].tags, ["Seedtable", "Seedtable tier A"]);
});
