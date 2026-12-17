import { load } from "cheerio";
import { getDomain } from "tldts";

import { fetchPage } from "./crawl";
import { extractCustomers } from "./extract";

// Finds where a vendor publishes its customers, so a vendor can be added (or a
// moved page found again) from its domain alone.

const PATHS = ["/customers", "/customer-stories", "/case-studies", "/customers/case-studies", "/resources/case-studies", "/success-stories", "/stories", "/resources/customer-stories"];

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

export async function probeCustomerPages(domain: string, name: string): Promise<ProbeResult> {
  let best: ProbeResult = null;
  for (const path of PATHS) {
    let page: { html: string; url: string };
    try { page = await fetchPage(`https://www.${domain}${path}`).catch(() => fetchPage(`https://${domain}${path}`)); } catch { continue; }
    const landed = new URL(page.url);
    // A redirect to another company or to an error page is not this vendor's customer list.
    if (getDomain(landed.hostname) !== domain || /404|not-found|error/i.test(landed.pathname) || landed.pathname === "/") continue;
    const scored = scoreCustomerPage(page.html, page.url, name);
    if (scored && (!best || scored.stories * 2 + scored.logos > best.stories * 2 + best.logos)) best = scored;
    if (best && best.stories >= 10) break;
  }
  return best;
}
