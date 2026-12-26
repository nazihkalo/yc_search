import { fetchScrapeHtml } from "../scrape-http";

const XML = /xml|text\/html|text\/plain/;
const MAX_SITEMAPS = 25;
const robots = new Map<string, Promise<{ allowed: (path: string) => boolean; sitemaps: string[] }>>();

export function parseRobots(text: string) {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  const sitemaps: string[] = [];
  let open = false;
  for (const raw of text.split(/\r?\n/)) {
    const match = raw.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    if (field === "sitemap") sitemaps.push(match[2]);
    else if (field === "user-agent") {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(match[2].toLowerCase());
      open = true;
    } else if (field === "allow" || field === "disallow") {
      open = false;
      if (match[2] && groups.length) groups.at(-1)!.rules.push({ allow: field === "allow", path: match[2] });
    }
  }
  const mine = groups.filter((group) => group.agents.some((agent) => agent !== "*" && agent && "ycsearch".startsWith(agent)));
  const rules = (mine.length ? mine : groups.filter((group) => group.agents.includes("*"))).flatMap((group) => group.rules);
  const matches = (pattern: string, path: string) =>
    new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`).test(path);
  return {
    sitemaps,
    // Longest matching rule wins; Allow wins a tie (RFC 9309).
    allowed: (path: string) => rules.filter((rule) => matches(rule.path, path))
      .sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0]?.allow ?? true,
  };
}

function robotsFor(origin: string) {
  let entry = robots.get(origin);
  if (!entry) {
    entry = fetchScrapeHtml(`${origin}/robots.txt`, { timeoutMs: 15_000, acceptTypes: /text|octet/ })
      .then((response) => {
        // An unreachable robots.txt (5xx) means stay out; a missing one means no rules.
        if (response.status >= 500) throw new Error(`robots.txt HTTP ${response.status}`);
        return parseRobots(response.ok ? response.html : "");
      });
    entry.catch(() => robots.delete(origin));
    robots.set(origin, entry);
  }
  return entry;
}

export async function fetchPage(url: string, maxBytes = 6_000_000, headers?: Record<string, string>, acceptTypes?: RegExp) {
  const target = new URL(url);
  if (!(await robotsFor(target.origin)).allowed(target.pathname + target.search)) throw new Error("Disallowed by robots.txt");
  const response = await fetchScrapeHtml(url, { timeoutMs: 40_000, maxBytes, headers, ...(acceptTypes ? { acceptTypes } : {}) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.html) throw new Error("Not an HTML page");
  return { html: response.html, url: response.url };
}

/** Every URL in the origin's sitemaps under a path prefix. */
export async function sitemapUrls(origin: string, prefix: string) {
  const rules = await robotsFor(origin);
  const queue = [...new Set([...rules.sitemaps, `${origin}/sitemap.xml`])];
  const visited = new Set<string>();
  const urls = new Set<string>();
  while (queue.length && visited.size < MAX_SITEMAPS) {
    const next = queue.shift()!;
    if (visited.has(next)) continue;
    visited.add(next);
    let xml: string;
    try { xml = (await fetchScrapeHtml(next, { timeoutMs: 30_000, maxBytes: 20_000_000, acceptTypes: XML })).html; } catch { continue; }
    const locations = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((match) => match[1].replace(/&amp;/g, "&"));
    if (/<sitemapindex/.test(xml)) {
      // Likely customer sitemaps first, so the visit budget is not spent on docs.
      queue.push(...locations.sort((a, b) => Number(/customer|case|stor|compan|portfolio/i.test(b)) - Number(/customer|case|stor|compan|portfolio/i.test(a))));
    } else for (const location of locations) {
      try {
        const url = new URL(location);
        if (url.pathname.startsWith(prefix) && rules.allowed(url.pathname)) urls.add(`${url.origin}${url.pathname}`);
      } catch { /* malformed sitemap entry */ }
    }
  }
  return [...urls];
}
