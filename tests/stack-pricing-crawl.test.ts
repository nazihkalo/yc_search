import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { BotCheckError, ScrapeRateLimitError } from "../lib/scrape-policy";
import { fetchScrapeHtml } from "../lib/scrape-http";
import { findPricing } from "../lib/stack/pricing/crawl";

// Sites are played by a stand-in for fetch. Each test uses its own domain: robots.txt and cooldowns are remembered.
const real = globalThis.fetch, delay = process.env.SCRAPE_DOMAIN_DELAY_MS;
let asked: string[] = [];
type Answer = Response | Error;
const html = (body: string) => new Response(`<html><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });
const failed = (cause: object) => Object.assign(new TypeError("fetch failed"), { cause });
const site = (answer: (url: URL) => Answer | undefined) => {
  globalThis.fetch = (async (input: string) => {
    asked.push(input);
    const found = answer(new URL(input)) ?? new Response("", { status: 404, headers: { "content-type": "text/html" } });
    if (found instanceof Error) throw found;
    if (!found.url) Object.defineProperty(found, "url", { value: input });
    return found;
  }) as typeof fetch;
};
const check = () => new Response("", { status: 429, headers: { "x-vercel-mitigated": "challenge" } });
const PRICES = "<h2>Pro plan</h2><p>$20 per month</p><h2>Team plan</h2><p>$50 per month</p><p>Pricing per user, billed monthly</p>";
beforeEach(() => { asked = []; process.env.SCRAPE_DOMAIN_DELAY_MS = "0"; });
afterEach(() => { globalThis.fetch = real; if (delay === undefined) delete process.env.SCRAPE_DOMAIN_DELAY_MS; else process.env.SCRAPE_DOMAIN_DELAY_MS = delay; });

test("a bot check marks the site blocked and is not tried again on its other pages", async () => {
  site((url) => (url.pathname === "/robots.txt" ? undefined : check()));
  assert.deepEqual(await findPricing({ domain: "checked.com", known: [] }), { blocked: true, pages: [] });
  assert.equal(asked.filter((url) => !url.endsWith("/robots.txt")).length, 1);
});

test("a real rate limit still waits, and other callers see a bot check as one", async () => {
  site((url) => (url.pathname === "/robots.txt" ? undefined : new Response("", { status: 429, headers: { "retry-after": "60" } })));
  await assert.rejects(findPricing({ domain: "busy.com", known: [] }), (error) => error instanceof ScrapeRateLimitError && !(error instanceof BotCheckError));
  site(() => check());
  await assert.rejects(fetchScrapeHtml("https://guarded.com/"), ScrapeRateLimitError);
});

test("prices already found are kept when a further page asks for a bot check", async () => {
  site((url) => (url.pathname === "/pricing" ? html(`${PRICES}<a href="/pricing/enterprise">Enterprise pricing</a>`) : url.pathname === "/robots.txt" ? undefined : check()));
  const found = await findPricing({ domain: "partly.com", known: [] });
  assert.equal(found.blocked, false);
  assert.deepEqual(found.pages.map((page) => page.url), ["https://partly.com/pricing"]);
});

test("a dead address does not hide that the site has no prices", async () => {
  site((url) => (url.hostname.startsWith("www.") ? failed({ code: "ENOTFOUND" }) : url.pathname === "/plans" ? failed({ message: "redirect count exceeded" }) : url.pathname === "/" ? html("<h1>Contact us</h1>") : undefined));
  assert.deepEqual(await findPricing({ domain: "noprices.com", known: [] }), { blocked: false, pages: [] });
});

test("a site that now sends every address to one page of another has no prices of its own", async () => {
  site((url) => {
    if (url.hostname === "www.bought.com") return failed({ code: "ENOTFOUND" });
    if (url.pathname === "/robots.txt") return undefined;
    const landed = html("<h1>We have been acquired</h1>");
    Object.defineProperty(landed, "url", { value: "https://buyer.com/news", writable: false });
    return landed;
  });
  assert.deepEqual(await findPricing({ domain: "bought.com", known: [] }), { blocked: false, pages: [] });
});

test("a site that cannot be reached, or a pricing page that fails for now, is an error with its reason", async () => {
  site(() => failed({ code: "ENOTFOUND" }));
  await assert.rejects(findPricing({ domain: "gone.com", known: [] }), /fetch failed: ENOTFOUND/);
  site((url) => (url.pathname === "/pricing" ? failed({ code: "ECONNRESET" }) : url.pathname === "/" ? html("<h1>Welcome</h1>") : undefined));
  await assert.rejects(findPricing({ domain: "flaky.com", known: [] }), /fetch failed: ECONNRESET/);
});
