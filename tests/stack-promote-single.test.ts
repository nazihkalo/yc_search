import assert from "node:assert/strict";
import { test } from "node:test";

import { checkSite, isDomainSlug, nameFromTitle, selectSingleVendorCustomers } from "../lib/stack/promote-single";

const row = (customer_name: string, customer_domain: string, vendor_id = "1") => ({ customer_name, customer_domain, vendor_id, vendor: `Vendor ${vendor_id}` });

test("only domains one vendor names are picked, minus hosts, institutions and what the index has", () => {
  const { picked, skipped } = selectSingleVendorCustomers([
    row("Acme", "acme.com"), row("Acme Inc", "acme.com"), row("Acme", "acme.com"),
    row("Shared", "shared.co", "1"), row("Shared", "shared.co", "2"),
    row("Blog", "someone.github.io"),
    row("State Agency", "arts.gov"), row("Uni", "ox.ac.uk"), row("Dept", "health.gov.au"),
    row("Known Site", "known.io"),
    row("Taken Name", "taken-name.io"),
    row("Success Case Mobidays", "mobidays.com"),
    row("Twin", "twin.com"), row("Twin", "twin.de"),
  ], new Set(["known.io"]), new Set(["takenname"]));
  assert.deepEqual(picked.map((item) => [item.name, item.domain]), [["Acme", "acme.com"], ["Mobidays", "mobidays.com"], ["Twin", "twin.com"]]);
  assert.deepEqual(skipped, { several_vendors: 1, not_a_company_site: 1, institution: 3, domain_exists: 1, name_exists: 2 });
});

test("a name that is just the domain label is replaced by the matching part of the homepage title", () => {
  assert.equal(isDomainSlug("orbussoftware", "orbussoftware.com"), true);
  assert.equal(isDomainSlug("Orbus Software", "orbussoftware.com"), false);
  assert.equal(isDomainSlug("skins", "skins.nl"), true);
  assert.equal(nameFromTitle("Orbus Software | Enterprise Architecture &amp; Business Architecture", "orbussoftware.com"), "Orbus Software");
  assert.equal(nameFromTitle("Home - HuLoop Automation", "huloop.ai"), "HuLoop");
  assert.equal(nameFromTitle("Yogaloft Frankfurt &#8211; Move, Stretch", "yogaloft-frankfurt.de"), "Yogaloft Frankfurt");
  // The brand can sit inside a longer part of the title.
  assert.equal(nameFromTitle("Stock Photos, Vectors and Royalty Free Images from 123RF", "123rf.com"), "123RF");
  assert.equal(nameFromTitle("Saskatoon Food Bank & Learning Centre", "saskatoonfoodbank.org"), "Saskatoon Food Bank");
  assert.equal(nameFromTitle("Marketing Agency for Local Businesses | Blackfeather Digital", "blackfeather.com"), "Blackfeather");
  assert.equal(nameFromTitle("Just a moment...", "canine.com"), null);
});

// Response.url is read-only, so a fake response sets it as its own property.
const respond = (body: string, status: number, url: string) => Object.defineProperty(new Response(body, { status }), "url", { value: url });
const fakeFetch = (status: number, body: string, finalUrl?: string) => (async (url: string) => respond(body, status, finalUrl ?? url)) as unknown as typeof fetch;

test("a site counts only when it answers on its own domain and is not parked", async () => {
  assert.deepEqual(await checkSite("acme.com", fakeFetch(200, "<title>Acme | Rockets</title>")), { status: "live", title: "Acme | Rockets", finalDomain: "acme.com" });
  assert.equal((await checkSite("acme.com", fakeFetch(200, "ok", "https://www.acme.com/en"))).status, "live");
  assert.deepEqual(await checkSite("autonomic.ai", fakeFetch(200, "<title>Ford</title>", "https://www.ford.com/")), { status: "moved", title: "Ford", finalDomain: "ford.com" });
  assert.equal((await checkSite("acme.com", fakeFetch(200, "This domain is for sale"))).status, "parked");
  assert.equal((await checkSite("acme.com", fakeFetch(403, "Access Denied"))).status, "blocked");
  assert.equal((await checkSite("acme.com", fakeFetch(404, "gone"))).status, "dead");
  const missing = (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: new Error("getaddrinfo ENOTFOUND acme.com") }); }) as unknown as typeof fetch;
  assert.equal((await checkSite("acme.com", missing)).status, "dead");
  const reset = (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: new Error("ECONNRESET") }); }) as unknown as typeof fetch;
  assert.equal((await checkSite("acme.com", reset)).status, "error");
});

test("a site that fails on https is tried again over http", async () => {
  const tried: string[] = [];
  const httpOnly = (async (url: string) => {
    tried.push(url);
    if (url.startsWith("https:")) throw new TypeError("fetch failed");
    return respond("<title>Old Shop</title>", 200, url);
  }) as unknown as typeof fetch;
  assert.equal((await checkSite("oldshop.com", httpOnly)).status, "live");
  assert.deepEqual(tried, ["https://oldshop.com", "http://oldshop.com"]);
});
