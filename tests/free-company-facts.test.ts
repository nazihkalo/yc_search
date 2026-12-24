import assert from "node:assert/strict";
import { test } from "node:test";

import { estimateFounded, fetchWithRetry, wikidataQuery } from "../scripts/backfill-free-company-facts";
import { extractSiteDescription } from "../lib/site-profile";

test("estimateFounded prefers Wikidata over domain age", () => {
  assert.deepEqual(estimateFounded({ wikidata: 2021, wayback: 2000, registered: 2001 }), { year: 2021, source: "wikidata" });
});

test("estimateFounded uses domain age only when both dates are recent and agree", () => {
  assert.deepEqual(estimateFounded({ wikidata: null, wayback: 2022, registered: 2023 }), { year: 2023, source: "domain_age" });
  assert.equal(estimateFounded({ wikidata: null, wayback: 2016, registered: 2019 }), null, "disagree by 3 years");
  assert.equal(estimateFounded({ wikidata: null, wayback: 2001, registered: 2001 }), null, "old domain, likely re-used");
  assert.equal(estimateFounded({ wikidata: null, wayback: 2022, registered: null }), null, "one source only");
});

test("extractSiteDescription takes og:description, then meta description, and skips junk", () => {
  const og = `<meta property="og:description" content="Plan &amp; ship   payroll for remote teams in 90 countries.">`;
  assert.equal(extractSiteDescription(og), "Plan & ship payroll for remote teams in 90 countries.");
  const fallback = `<meta property="og:description" content="Just another WordPress site"><meta name="description" content="Industrial robots that learn new tasks from a single demonstration.">`;
  assert.equal(extractSiteDescription(fallback), "Industrial robots that learn new tasks from a single demonstration.");
  assert.equal(extractSiteDescription(`<meta name="description" content="Home">`), null);
  const long = `<meta name="description" content="${"word ".repeat(100)}">`;
  assert.ok(extractSiteDescription(long)!.length <= 281);
});

test("wikidataQuery lists http, https and www variants with and without a trailing slash", () => {
  const q = wikidataQuery(["acme.io"]);
  for (const v of ["<http://acme.io>", "<https://www.acme.io/>", "<https://acme.io/>"]) assert.ok(q.includes(v), v);
  assert.equal((q.match(/acme\.io/g) ?? []).length, 8);
});

test("fetchWithRetry waits as long as Retry-After asks, and gives up on a very long one", async () => {
  const original = globalThis.fetch;
  const waits: number[] = [];
  const wait = async (ms: number) => { waits.push(ms); };
  const limited = (seconds: string) => new Response("", { status: 429, headers: { "retry-after": seconds } });
  try {
    let count = 0;
    globalThis.fetch = (async () => ++count === 1 ? limited("45") : new Response("ok")) as typeof fetch;
    assert.equal((await fetchWithRetry("https://x.example", {}, 4, wait))?.status, 200);
    assert.deepEqual(waits, [45_000]);
    globalThis.fetch = (async () => limited("86400")) as typeof fetch;
    assert.equal(await fetchWithRetry("https://x.example", {}, 4, wait), null);
    assert.equal(waits.length, 1);
  } finally { globalThis.fetch = original; }
});
