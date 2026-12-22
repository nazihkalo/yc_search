import assert from "node:assert/strict";
import test from "node:test";

import OpenAI from "openai";

import { ScrapeRateLimitError } from "../lib/scrape-policy";
import { embedWithinLimit } from "../scripts/embed-companies";
import {
  candidateLinks, condense, crawlCompany, fetchPage, fundingTotal, isGrant, isModelOutage, nextDeferral, pageText, runSiteFacts, verifyFacts,
} from "../scripts/extract-site-facts";

test("candidate links stay on the company's site and put funding articles first", () => {
  const html = `<a href="/about">About</a><a href="https://www.acme.com/blog/acme-raises-series-a">Acme raises $12M</a>
    <a href="https://other.com/about">Partner</a><a href="/pricing">Pricing</a><a href="/about#team">Team</a>`;
  assert.deepEqual(candidateLinks(html, "https://acme.com/"), ["https://www.acme.com/blog/acme-raises-series-a", "https://acme.com/about"]);
  assert.deepEqual(candidateLinks(html, "https://acme.com/", true), ["https://www.acme.com/blog/acme-raises-series-a"]);
});

test("page text drops navigation and scripts but keeps the copyright line", () => {
  const html = `<nav><p>Founded menu item that should go away</p></nav><script>var x = "raised $1B";</script>
    <main><p>Acme was founded in 2019 by two engineers in Berlin.</p></main><footer>© 2025 Acme GmbH. All rights reserved</footer>`;
  const text = pageText(html);
  assert.match(text, /founded in 2019/);
  assert.doesNotMatch(text, /menu item|raised \$1B/);
  assert.match(text, /© 2025 Acme GmbH/);
});

test("condense keeps only lines that could state a founding or funding fact", () => {
  const context = condense([{ url: "https://acme.com/about", text: "We love customers and great design.\nAcme raised a $12 million Series A led by Index.\nSince 2015 we have shipped widgets." }]);
  assert.equal(context, "### https://acme.com/about\nAcme raised a $12 million Series A led by Index.\nSince 2015 we have shipped widgets.");
  assert.equal(condense([{ url: "https://acme.com", text: "Nothing relevant here at all." }]), "");
});

test("facts without a verbatim quote, or with a year the quote does not contain, are dropped", () => {
  const context = "### https://acme.com/about\nAcme was founded in 2019 in Berlin.\nAcme raised a $12 million Series A led by Index.";
  const facts = verifyFacts({
    founded_year: { value: 2018, quote: "Acme was founded in 2019 in Berlin.", url: "https://acme.com/about" },
    total_funding_usd: { value: 50_000_000, quote: "Acme has raised $50M in total", url: "https://acme.com/about" },
    rounds: [
      { kind: "equity" as const, stage: "series a", amount_usd: 12_000_000, date: null, lead_investors: ["Index"], quote: "Acme raised a  $12 million Series A led by Index.", url: "https://acme.com/about" },
      { kind: "equity" as const, stage: "seed", amount_usd: 3_000_000, date: null, lead_investors: [], quote: "Acme raised a $3M seed", url: "https://acme.com/about" },
      { kind: "equity" as const, stage: "series a", amount_usd: 12_000_000, date: null, lead_investors: ["Index"], quote: "Acme raised a $12 million Series A led by Index.", url: "https://acme.com/about" },
    ],
  }, context);
  assert.equal(facts.founded_year, null);
  assert.equal(facts.total_funding_usd, null);
  assert.deepEqual(facts.rounds.map((round) => round.stage), ["series a"]);
});

test("grants and awards are not funding rounds, but a seed round that mentions an award is", () => {
  assert.equal(isGrant("UtilityAPI has received a $762,000 cooperative award from the U.S. Department of Energy"), true);
  assert.equal(isGrant("We won an SBIR Phase II grant"), true);
  assert.equal(isGrant("Award-winning Acme raised a $4M seed round"), false);
  assert.equal(isGrant("Acme raised a $12 million Series A led by Index."), false);
});

test("funding total is the larger of a stated total and the sum of the rounds", () => {
  const round = (amount_usd: number | null) => ({ kind: "equity" as const, stage: "unknown", amount_usd, date: null, lead_investors: [], quote: "q", url: "u" });
  const stale = { value: 55_000_000, quote: "q", url: "u" };
  assert.equal(fundingTotal({ founded_year: null, total_funding_usd: stale, rounds: [round(15_300_000), round(40_000_000), round(100_000_000)] }), 155_300_000);
  assert.equal(fundingTotal({ founded_year: null, total_funding_usd: { ...stale, value: 3_000_000_000 }, rounds: [round(2_000_000_000)] }), 3_000_000_000);
  assert.equal(fundingTotal({ founded_year: null, total_funding_usd: null, rounds: [round(null)] }), null);
});

test("only equity rounds are kept: debt, public offerings and the debt half of a mixed sentence are dropped", () => {
  const context = "### https://vast.com/news\nThe latest financing includes $300 million in Series A equity and $200 million in debt.\nWe priced a $100 million public offering.";
  const quote = "The latest financing includes $300 million in Series A equity and $200 million in debt.";
  const round = (kind: "equity" | "debt" | "public_offering", stage: string, amount_usd: number, text = quote) => ({ kind, stage, amount_usd, date: null, lead_investors: [], quote: text, url: "https://vast.com/news" });
  const facts = verifyFacts({ founded_year: null, total_funding_usd: null, rounds: [
    round("equity", "series a", 300_000_000), round("debt", "unknown", 200_000_000), round("public_offering", "unknown", 100_000_000, "We priced a $100 million public offering."),
  ] }, context);
  assert.deepEqual(facts.rounds.map((kept) => [kept.kind, kept.amount_usd]), [["equity", 300_000_000]]);
});

test("condensed text has no lone surrogates, which would make the request invalid JSON", () => {
  const cut = "Acme raised a $5M seed round 🚀".slice(0, -1);
  assert.equal(condense([{ url: "https://acme.com", text: cut }]).isWellFormed(), true);
});

const site = (path: string) => `https://limited-${path}.example`;
async function withFetch<T>(responses: (url: string) => Response, run: (calls: string[]) => Promise<T>) {
  const original = globalThis.fetch, delay = process.env.SCRAPE_DOMAIN_DELAY_MS;
  const calls: string[] = [];
  process.env.SCRAPE_DOMAIN_DELAY_MS = "0";
  globalThis.fetch = (async (url: string) => { calls.push(String(url)); return responses(String(url)); }) as typeof fetch;
  try { return await run(calls); }
  finally { globalThis.fetch = original; if (delay === undefined) delete process.env.SCRAPE_DOMAIN_DELAY_MS; else process.env.SCRAPE_DOMAIN_DELAY_MS = delay; }
}
const htmlPage = () => new Response("<p>Acme was founded in 2019 in Berlin.</p>", { headers: { "content-type": "text/html" } });

test("a rate-limited page is retried after the cooldown the site asks for", async () => {
  let count = 0;
  await withFetch(() => ++count === 1 ? new Response("", { status: 429, headers: { "retry-after": "1" } }) : htmlPage(), async (calls) => {
    const waits: number[] = [];
    const page = await fetchPage(site("a"), async (ms) => { waits.push(ms); await new Promise((resolve) => setTimeout(resolve, ms)); });
    assert.match(page!.html, /founded in 2019/);
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [1000]);
  });
});

test("a long cooldown is thrown, not reported as a missing page, while a 404 is a missing page", async () => {
  await withFetch(() => new Response("", { status: 429, headers: { "retry-after": "3600" } }), async (calls) => {
    await assert.rejects(fetchPage(site("b")), ScrapeRateLimitError);
    assert.equal(calls.length, 1);
  });
  await withFetch(() => new Response("", { status: 404 }), async () => assert.equal(await fetchPage(site("c")), null));
});

test("a rate limit midway fails the crawl, except on the last attempt, which keeps the pages read", async () => {
  const fetch = async (url: string) => {
    if (url !== "https://acme.example") throw new ScrapeRateLimitError(3_600_000, 429);
    return { url, html: `<p>Acme was founded in 2019 in Berlin.</p><a href="/about">About</a><a href="/news">News</a>` };
  };
  await assert.rejects(crawlCompany("https://acme.example", { fetch }), ScrapeRateLimitError);
  assert.equal((await crawlCompany("https://acme.example", { fetch, acceptPartial: true })).pages.length, 1);
  const allLimited = async () => { throw new ScrapeRateLimitError(3_600_000, 429); };
  await assert.rejects(crawlCompany("https://acme.example", { fetch: allLimited, acceptPartial: true }), ScrapeRateLimitError);
});

test("failed companies wait for the longer of the cooldown and the retry delay, then a day after three failures", () => {
  const first = nextDeferral(undefined, new Error("x"), 0);
  assert.deepEqual(first, { attempts: 1, retryAt: 600_000 });
  const second = nextDeferral(first, new ScrapeRateLimitError(3_600_000), 0);
  assert.deepEqual(second, { attempts: 2, retryAt: 3_600_000 });
  assert.deepEqual(nextDeferral(second, new Error("x"), 0), { attempts: 3, retryAt: 86_400_000 });
});

test("a run stops when OpenAI keeps failing, and results are only stored for companies that were read", async () => {
  const companies = Array.from({ length: 50 }, (_, id) => ({ id, name: `C${id}`, website: "https://acme.example" }));
  const failed: number[] = [], stored: number[] = [];
  const limited = new OpenAI.APIError(429, undefined, "rate limited", undefined);
  assert.equal(isModelOutage(limited), true);
  assert.equal(isModelOutage(new OpenAI.APIError(400, undefined, "bad input", undefined)), false);
  const summary = await runSiteFacts(companies, {
    concurrency: 1,
    extract: async (company) => { if (Number(company.name.slice(1)) > 1) throw limited; return { pages: [], homeOk: true, contextChars: 0, facts: null, rejected: 0, cost: 0 }; },
    onResult: async (company) => { stored.push(company.id); }, onError: (company) => failed.push(company.id),
  });
  assert.deepEqual(stored, [0, 1]);
  assert.equal(failed.length, 10);
  assert.equal(summary.modelOutage, true);
});

test("text too long for the embedding model is shortened, and other errors pass through", async () => {
  const embed = async (input: string) => {
    if (input.length > 10_000) throw Object.assign(new Error("400 Invalid 'input': maximum context length is 8192 tokens."), { status: 400 });
    return [input.length];
  };
  const [length] = await embedWithinLimit("漢".repeat(28_000), embed);
  assert.ok(length > 5_000 && length <= 10_000);
  await assert.rejects(embedWithinLimit("x", async () => { throw new Error("boom"); }), /boom/);
});

test("a homepage gets a second try after a dropped connection or 5xx, other pages do not", async () => {
  const noWait = async () => {};
  for (const [name, glitch] of [["d", () => { throw new TypeError("fetch failed"); }], ["e", () => new Response("", { status: 502 })]] as const) {
    let count = 0;
    await withFetch(() => ++count === 1 ? glitch() : htmlPage(), async () => assert.ok(await fetchPage(site(name), noWait, true)));
    count = 0;
    await withFetch(() => ++count === 1 ? glitch() : htmlPage(), async () => assert.equal(await fetchPage(site(`${name}2`), noWait), null));
  }
  await withFetch(() => new Response("", { status: 502 }), async (calls) => {
    assert.equal(await fetchPage(site("f"), noWait, true), null);
    assert.equal(calls.length, 2);
  });
});
