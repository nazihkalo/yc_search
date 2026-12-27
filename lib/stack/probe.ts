import { load } from "cheerio";
import { getDomain } from "tldts";

import { fetchPage } from "./crawl";
import { extractCustomers, extractHomepageLogos } from "./extract";

// Finds where a vendor publishes its customers, so a vendor can be added (or a
// moved page found again) from its domain alone.

const PATHS = ["/customers", "/customer-stories", "/case-studies", "/customers/case-studies", "/resources/case-studies", "/success-stories", "/stories", "/resources/customer-stories"];

/** Raised when the search gets better, so vendors it missed before are looked at again. */
export const PROBE_VERSION = 2;
const MAX_LINKED = 4;

export type ProbeResult = { customersUrl: string; casePrefix: string | null; stories: number; logos: number } | null;

/** Path prefixes that look like the home of individual customer stories, most linked first. */
export function storyPrefixes(html: string, pageUrl: string) {
  const $ = load(html);
  const site = getDomain(new URL(pageUrl).hostname);
  const counts = new Map<string, number>();
  $("a[href]").each((_, link) => {
    try {
      const url = new URL($(link).attr("href")!, pageUrl);
      const parts = url.pathname.split("/").filter(Boolean);
      if (getDomain(url.hostname) !== site) return;
      for (const depth of [1, 2, 3]) {
        if (parts.length <= depth) continue;
        const prefix = `/${parts.slice(0, depth).join("/")}/`;
        if (/customer|case|stor|success/i.test(prefix)) counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
      }
    } catch { /* not a URL */ }
  });
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, 3).map(([prefix]) => prefix);
}

/** Scores one candidate page. Null when it is not a customer page worth crawling. */
export function scoreCustomerPage(html: string, pageUrl: string, name: string): ProbeResult {
  let best: ProbeResult = null;
  for (const prefix of [...storyPrefixes(html, pageUrl), null]) {
    const found = extractCustomers(html, pageUrl, prefix ?? undefined, name);
    const candidate = { customersUrl: pageUrl, casePrefix: found.stories.length >= 3 ? prefix : null, stories: prefix ? found.stories.length : 0, logos: found.logos.length };
    if (!best || candidate.stories * 2 + candidate.logos > best.stories * 2 + best.logos) best = candidate;
  }
  // A handful of images is what any marketing page has; require a real list.
  return best && (best.stories >= 3 || best.logos >= 8) ? best : null;
}

const CUSTOMER_PATH = /^(?:our-)?(?:customers?|clients?|customer-stories|client-stories|case-stud(?:y|ies)|success-stories|customer-success(?:-stories)?|customer-case-studies|stories)$/i;
const CUSTOMER_TEXT = /^(?:our |all |view (?:all )?|see (?:all )?|read (?:all )?)?(?:customers|clients|(?:customer|client|success|customer success) stories|case studies)$/i;

/** Pages on the vendor's own site that its homepage links to as its customers, most likely first. */
export function linkedCustomerPages(html: string, pageUrl: string) {
  const $ = load(html);
  const site = getDomain(new URL(pageUrl).hostname);
  const pages = new Map<string, number>();
  $("a[href]").each((_, link) => {
    let url: URL;
    try { url = new URL($(link).attr("href")!, pageUrl); } catch { return; }
    if (!/^https?:$/.test(url.protocol) || getDomain(url.hostname) !== site || /^(?:app|dashboard|login|help|support|docs)\./i.test(url.hostname)) return;
    const parts = url.pathname.split("/").filter(Boolean);
    const at = parts.findIndex((part) => CUSTOMER_PATH.test(part));
    const named = CUSTOMER_TEXT.test($(link).text().replace(/\s+/g, " ").trim());
    // A link to one story also gives away the list above it.
    if (at >= 0 && at <= 2) { const list = `${url.origin}/${parts.slice(0, at + 1).join("/")}`; pages.set(list, (pages.get(list) ?? 0) + (at === parts.length - 1 ? 3 : 1)); }
    if (named && parts.length) { const page = `${url.origin}/${parts.join("/")}`; pages.set(page, (pages.get(page) ?? 0) + 5); }
  });
  return [...pages].sort((a, b) => b[1] - a[1]).slice(0, MAX_LINKED).map(([url]) => url);
}

/**
 * Looks for a vendor's customer list: pages its homepage links to, then the
 * usual addresses. `homepage` also accepts the homepage's own logo row, for
 * vendors known to be tools; any shop or charity has images on its homepage.
 */
export async function probeCustomerPages(domain: string, name: string, options: { homepage?: boolean; fetch?: typeof fetchPage } = {}): Promise<ProbeResult> {
  const read = options.fetch ?? fetchPage;
  const onSite = (path: string) => read(`https://www.${domain}${path}`).catch(() => read(`https://${domain}${path}`));
  let best: ProbeResult = null;
  const home = await onSite("/").catch(() => null);
  const linked = home && getDomain(new URL(home.url).hostname) === domain ? linkedCustomerPages(home.html, home.url) : [];
  const tried = new Set(linked.map((url) => new URL(url).pathname));
  for (const target of [...linked, ...PATHS.filter((path) => !tried.has(path))]) {
    let page: { html: string; url: string };
    try { page = await (target.startsWith("/") ? onSite(target) : read(target)); } catch { continue; }
    const landed = new URL(page.url);
    // A redirect to another company or to an error page is not this vendor's customer list.
    if (getDomain(landed.hostname) !== domain || /404|not-found|error/i.test(landed.pathname) || landed.pathname === "/") continue;
    const scored = scoreCustomerPage(page.html, page.url, name);
    if (scored && (!best || scored.stories * 2 + scored.logos > best.stories * 2 + best.logos)) best = scored;
    if (best && best.stories >= 10) break;
  }
  if (!best && options.homepage && home && getDomain(new URL(home.url).hostname) === domain) {
    const logos = extractHomepageLogos(home.html, home.url, name).logos.length;
    if (logos) best = { customersUrl: home.url, casePrefix: null, stories: 0, logos };
  }
  return best;
}
