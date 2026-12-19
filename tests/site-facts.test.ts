import assert from "node:assert/strict";
import test from "node:test";

import { candidateLinks, condense, fundingTotal, isGrant, pageText, verifyFacts } from "../scripts/extract-site-facts";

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
