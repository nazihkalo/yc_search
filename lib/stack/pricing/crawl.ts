import { getDomain } from "tldts";

import { fetchBrowserDocument } from "../../scrape-browser";
import { BotCheckError, ScrapeRateLimitError } from "../../scrape-policy";
import { fetchPage } from "../crawl";
import { hasMoney, isFuller, joinPrices, looksLikePricing, MONEY, plainLines, pricingLinks, rawLines, talksPrice } from "./page";

// Finds a vendor's pricing pages and reads their text. Plain requests first; a
// page that arrives with hardly an amount on it is opened in a browser once. A site
// that refuses crawlers is left alone.

/** Pages a crawl cannot find by itself: API price lists apart from the plans page, or products with their own. */
export const PRICING_PAGES: Record<string, string[]> = {
  "openai.com": ["https://developers.openai.com/api/docs/pricing", "https://chatgpt.com/pricing/", "https://openai.com/business/pricing/"],
  "anthropic.com": ["https://claude.com/pricing"],
  "salesforce.com": ["https://www.salesforce.com/sales/pricing/", "https://www.salesforce.com/service/pricing/"],
  "hubspot.com": ["https://www.hubspot.com/pricing/crm", "https://www.hubspot.com/pricing/marketing"],
  "mailchimp.com": ["https://mailchimp.com/pricing/marketing/"],
  "sendgrid.com": ["https://www.twilio.com/en-us/products/email-api/pricing", "https://sendgrid.com/en-us/pricing"],
  "segment.com": ["https://segment.com/pricing/"],
  "cloudflare.com": ["https://www.cloudflare.com/plans/", "https://developers.cloudflare.com/workers/platform/pricing/"],
  "atlassian.com": ["https://www.atlassian.com/software/jira/pricing", "https://www.atlassian.com/software/confluence/pricing"],
  "datadoghq.com": ["https://www.datadoghq.com/pricing/list/", "https://www.datadoghq.com/pricing/"],
  "x.ai": ["https://docs.x.ai/developers/pricing", "https://docs.x.ai/developers/models"],
  "plausible.io": ["https://plausible.io/"],
  "firebase.com": ["https://firebase.google.com/pricing"],
  "teams.microsoft.com": ["https://www.microsoft.com/en-us/microsoft-teams/compare-microsoft-teams-business-options"],
  "tavily.com": ["https://www.tavily.com/pricing", "https://docs.tavily.com/documentation/api-credits"],
  "voyageai.com": ["https://docs.voyageai.com/docs/pricing"],
  "elevenlabs.io": ["https://elevenlabs.io/pricing", "https://elevenlabs.io/pricing/api"],
};
/** Prices sit in a slider on the page, and the vendor's plain-text copy is known to list them all. */
const COMPLETE_COPY = new Set(["posthog.com"]);
const GUESSES = ["/pricing", "/plans", "/pricing-plans"];
const MAX_PAGES = 4;
// Asks sites that pick a language or currency by request for the US English page.
const HEADERS = { "Accept-Language": "en-US,en;q=0.9" };

export type PricingPage = { url: string; lines: string[]; rendered: boolean };
export type Found = { pages: PricingPage[]; blocked: boolean };
type Opened = PricingPage & { html: string; /** The site began asking for a bot check once this page was read. */ checked?: boolean };

/** An address that will never answer, such as a www nobody set up. Says nothing about the rest of the site. */
const deadEnd = (error: unknown) => /ENOTFOUND|redirect count exceeded|ERR_TLS_CERT_ALTNAME_INVALID/.test(String(error));
/** "fetch failed" with its reason, which fetch keeps in the cause. */
function explained(error: unknown) {
  const cause = error instanceof Error ? error.cause as { code?: string; message?: string } | undefined : undefined;
  return cause?.code || cause?.message ? new Error(`${(error as Error).message}: ${cause.code ?? cause.message}`, { cause }) : error;
}
const refused = (error: unknown) => /HTTP (401|403|451)|robots\.txt/.test(String(error));

/** The vendor's own plain-text copy of the page, or null. A slider on the page is a table there. */
async function plainCopy(url: string): Promise<string[] | null> {
  const address = new URL(url);
  address.search = address.hash = "";
  address.pathname = `${address.pathname.replace(/\/$/, "").replace(/\.html?$/, "")}.md`;
  try {
    const { html: text } = await fetchPage(address.href, 2_000_000, HEADERS, /^text\/(markdown|plain|x-markdown)/);
    return /^\s*<(!doctype|html)/i.test(text) ? null : plainLines(text);
  } catch (error) { if (error instanceof ScrapeRateLimitError) throw error; return null; }
}

async function open(url: string): Promise<Opened> {
  const page = await openPage(url);
  if (!looksLikePricing(page.url)) return page;
  let plain: string[] | null;
  try { plain = await plainCopy(page.url); }
  catch (error) { if (error instanceof BotCheckError) return { ...page, checked: true }; throw error; }
  // One of the two is read, never both: the same plan in two wordings would count twice.
  return plain && (isFuller(plain, page.lines) || COMPLETE_COPY.has(getDomain(page.url) ?? "") && hasMoney(plain)) ? { ...page, lines: plain, rendered: false } : page;
}

async function openPage(url: string): Promise<Opened> {
  const { html, url: landed } = await fetchPage(url, 6_000_000, HEADERS);
  // Prices in boxes of their own are usually a slider's, and only a browser shows what it can say: counted as printed.
  const printed = rawLines(html), lines = joinPrices(printed);
  const amounts = (list: string[]) => list.filter((line) => MONEY.test(line)).length;
  if (amounts(printed) > 1 || !looksLikePricing(landed)) return { url: landed, lines, rendered: false, html };
  // Prices drawn by script. fetchPage has already checked robots.txt for this address.
  try {
    const document = await fetchBrowserDocument(landed);
    const drawn = (document.text ?? document.markdown ?? "").split("\n").map((line) => line.replace(/[\s\u00a0]+/g, " ").trim()).filter(Boolean);
    if (amounts(drawn) > amounts(printed) || !talksPrice(printed) && drawn.length > printed.length) return { url: landed, lines: joinPrices(drawn), rendered: true, html };
  } catch (error) { if (error instanceof ScrapeRateLimitError) throw error; /* no browser here, or the page would not open: keep the plain text */ }
  return { url: landed, lines, rendered: false, html };
}

export async function findPricing(vendor: { domain: string; known: string[] }): Promise<Found> {
  const site = getDomain(vendor.domain) ?? vendor.domain, hosts = [...new Set([vendor.domain, `www.${site}`, site])];
  const pages: Opened[] = [], seen = new Set<string>();
  let blocked = false, checked = false, reached = false, failed: unknown = null, dead: unknown = null;
  const visit = async (url: string) => {
    const key = url.replace(/\/$/, "");
    if (checked || seen.has(key)) return null;
    seen.add(key);
    try {
      const page = await open(url), landed = page.url.replace(/[?#].*$/, "").replace(/\/$/, "");
      reached = true;
      if (page.checked) checked = true;
      if (landed !== key && seen.has(landed)) return null;
      seen.add(landed);
      return page;
    } catch (thrown) {
      const error = explained(thrown);
      // Every other page of the site would meet the same check.
      if (error instanceof BotCheckError) { blocked = checked = true; return null; }
      if (error instanceof ScrapeRateLimitError) throw error;
      if (refused(error)) blocked = true; else if (deadEnd(error)) dead = error; else if (!/HTTP 4\d\d|Not an HTML/.test(String(error))) failed = error;
      return null;
    }
  };
  // A guess that lands on the homepage or on an unrelated page is no pricing page.
  const useful = (page: Opened | null): page is Opened => page !== null && looksLikePricing(page.url) && talksPrice(page.lines);

  const listed = PRICING_PAGES[vendor.domain.replace(/^www\./, "")] ?? [];
  for (const url of listed.length ? listed : vendor.known) { const page = await visit(url); if (page && talksPrice(page.lines)) pages.push(page); }
  if (!pages.length) for (const path of GUESSES) {
    for (const host of hosts.slice(0, path === "/pricing" ? 2 : 1)) { const page = await visit(`https://${host}${path}`); if (useful(page)) { pages.push(page); break; } }
    if (pages.length) break;
  }
  if (!pages.length && !blocked) {
    for (const host of hosts) {
      const home = await visit(`https://${host}/`);
      if (!home) continue;
      for (const url of pricingLinks(home.html, home.url, [site, getDomain(new URL(home.url).hostname) ?? site]).slice(0, 3)) { const page = await visit(url); if (useful(page)) pages.push(page); if (pages.length >= 2) break; }
      break;
    }
  }
  if (!pages.length && !blocked && (failed || dead && !reached)) throw failed ?? dead;
  // The first page often only links to one page per product.
  if (pages.length && !listed.length) {
    const lead = pages[0], domains = [site, getDomain(new URL(lead.url).hostname) ?? site];
    for (const url of pricingLinks(lead.html, lead.url, domains)) {
      if (pages.length >= MAX_PAGES || seen.size > 12) break;
      const page = await visit(url);
      if (useful(page)) pages.push(page);
    }
  }
  return { blocked: blocked && !pages.length, pages: pages.map(({ url, lines, rendered }) => ({ url: url.replace(/[?#].*$/, ""), lines, rendered })) };
}
