import { load } from "cheerio";
import { getDomain } from "tldts";

import { companyDomain } from "../company-discovery/extract";

/** A link to an individual customer story. `name` is null until the story page identifies the customer. */
export type Story = { url: string; slug: string; name: string | null; text: string };
export type Logo = { name: string; key: string };

export function nameKey(value: string) {
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&amp;|&/g, "and").replace(/[^\p{L}\p{N}]/gu, "");
}

// Hosts that show up on nearly every page and never identify a customer.
const NOISE_DOMAINS = new Set(["linkedin.com", "twitter.com", "x.com", "facebook.com", "instagram.com", "youtube.com",
  "youtu.be", "tiktok.com", "github.com", "medium.com", "crunchbase.com", "wikipedia.org", "google.com", "apple.com",
  "techcrunch.com", "forbes.com", "bloomberg.com", "spotify.com", "discord.gg", "discord.com", "reddit.com", "t.co",
  "bit.ly", "hubspot.com", "hubspotusercontent.com", "website-files.com", "cloudfront.net", "sanity.io", "vimeo.com",
  "wistia.com", "calendly.com", "g2.com", "gartner.com", "trustradius.com", "capterra.com", "ycombinator.com",
  "producthunt.com", "news.ycombinator.com", "theinformation.com", "nytimes.com", "wsj.com", "greenhouse.io", "lever.co",
  "substack.com", "bsky.app", "threads.net", "whatsapp.com", "t.me", "schema.org", "w3.org", "cookiebot.com", "onetrust.com"]);

const GENERIC_NAME = /^(?:logo|logos|icon|image|img|photo|avatar|arrow|close|menu|search|home|play|quote|quotes|star|stars|check|background|hero|banner|customer|customers|company|company logo|customer logo|case study|case studies|read more|learn more|view all|all|index|overview|new|blog|partner|partners|feed|rss|en|de|fr|es|ja|story|stories|success stories|testimonials?|enterprise|startups?|page|untitled|screenshot|illustration|thumbnail|placeholder|soc ?2.*|gdpr|hipaa|iso.*|g2.*|gartner.*|linkedin|twitter|x|youtube|facebook|instagram|discord|github)$/i;

export function cleanName(raw: string | undefined | null) {
  if (!raw) return null;
  const name = raw.replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()
    .replace(/^(?:logo (?:of|for)|image showing|the)\s+/i, "")
    .replace(/[’']s\s+logo\b.*$/i, "")
    .replace(/\s*[-–|:]?\s*\b(?:company\s+)?(?:logo(?:mark|type)?|wordmark|icon|brand ?mark|case study|customer story)\b.*$/i, "")
    .replace(/\.(?:svg|png|jpe?g|webp|avif)$/i, "").replace(/[.,;:]+$/, "").trim();
  if (name.length < 2 || name.length > 48 || name.split(" ").length > 5) return null;
  if (GENERIC_NAME.test(name) || /^\d+$/.test(name) || /https?:/.test(name)) return null;
  return name;
}

function nameFromFile(src: string) {
  let file: string;
  try { file = decodeURIComponent(new URL(src, "https://x.invalid").pathname.split("/").pop() ?? ""); } catch { return null; }
  const base = file.replace(/\.[a-z0-9]+$/i, "").replace(/^(?:[0-9a-f]{16,}_)+/i, "")
    .replace(/[-_ ]?(?:customer|company|brand)?[-_ ]?logo(?:mark|type)?s?\b/gi, " ").replace(/^logo[-_ ]/i, "")
    .replace(/[-_ ](?:white|black|dark|light|color|colour|grey|gray|mono|full|horizontal|wordmark|trimmed|cropped|final|\d+x?\d*)\b/gi, " ")
    .replace(/[-_]+/g, " ").replace(/\s+(?=\S*\d)(?=\S*[a-z])(?=\S*[A-Z])\S{8,}$/, "").trim();
  return /[0-9a-f]{12,}/i.test(base) ? null : cleanName(base);
}

const titleCase = (slug: string) => slug.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

/** The path after the prefix, when the URL is an individual story and not an index. */
export function caseSlug(url: URL, casePrefix: string) {
  // Localised sites insert a language segment; only the canonical copy is kept.
  if (!url.pathname.startsWith(casePrefix)) return null;
  const rest = url.pathname.slice(casePrefix.length).replace(/\/+$/, "").replace(/\.html?$/, "");
  const slug = rest.split("/").pop() ?? "";
  if (!slug || /\.|^\d+$/.test(slug) && !/\.(?:com|ai|io)$/.test(slug)) return null;
  if (/^(?:all|index|page|category|categories|tag|search|videos?|feed|rss|en|de|fr|es|jp|ja)$/i.test(slug) || /\/(?:page|category|tag)\//.test(`/${rest}`)) return null;
  return slug.toLowerCase();
}

const NARRATIVE = /^(?:how|why|when|from|building|scaling|inside|the|using|meet|case-study|customer-story)-|-(?:uses?|using|with|builds?|built|scales?|scaled|cuts?|reduces?|reduced|improves?|increases?|saves?|powers?|to|and-the|achieves?|boosts?|accelerates?|transforms?|delivers?|story|spotlight|migrates?|relies)(?:-|$)/;

/** A slug is trusted as a company name only when it reads like one. */
export function nameFromSlug(slug: string) {
  const bare = slug.replace(/^(?:case-study|customer-story)-|-(?:case-study|customer-story|story|customer-spotlight)$/g, "");
  if (bare.split("-").length > 4 || NARRATIVE.test(bare)) return null;
  return cleanName(titleCase(bare));
}

/** Prefixes such as /blog/ mix customer stories with everything else. */
export const isStoryPrefix = (prefix: string) => /customer|case|stor|users|success/i.test(prefix);

export function storyFromUrl(url: URL, casePrefix: string): Story | null {
  const slug = caseSlug(url, casePrefix);
  if (!slug) return null;
  return { url: `${url.origin}${url.pathname}`, slug, name: isStoryPrefix(casePrefix) ? nameFromSlug(slug) : null, text: "" };
}

export function extractCustomers(html: string, pageUrl: string, casePrefix: string | undefined, providerName: string) {
  const $ = load(html);
  $("script,style,noscript,nav,footer,header,form,[role=navigation],[role=contentinfo]").remove();
  const provider = nameKey(providerName);
  const providerDomain = getDomain(new URL(pageUrl).hostname);
  const stories = new Map<string, Story>();
  const logos = new Map<string, Logo>();

  if (casePrefix) $("a[href]").each((_, el) => {
    let url: URL;
    try { url = new URL($(el).attr("href")!, pageUrl); } catch { return; }
    if (getDomain(url.hostname) !== providerDomain) return;
    const story = storyFromUrl(url, casePrefix);
    if (!story) return;
    const image = $(el).find("img[alt]").toArray().map((img) => cleanName($(img).attr("alt"))).find((name) => name && nameKey(name).length >= 3 && slugMentions(story.slug, nameKey(story.slug), nameKey(name)));
    const name = image ?? story.name;
    if (name && nameKey(name) === provider) return;
    const text = $(el).text().replace(/\s+/g, " ").trim().slice(0, 280);
    const previous = stories.get(story.url);
    stories.set(story.url, { ...story, name: previous?.name ?? name, text: previous && previous.text.length > text.length ? previous.text : text });
  });

  $("img,svg[aria-label],[role=img][aria-label]").each((_, el) => {
    const node = $(el);
    const src = node.attr("src") ?? node.attr("data-src") ?? "";
    const alt = node.attr("alt") ?? node.attr("aria-label");
    const context = `${src} ${node.attr("class") ?? ""} ${node.parents().slice(0, 4).map((__, parent) => $(parent).attr("class") ?? "").get().join(" ")}`;
    const name = cleanName(alt) ?? (src && /logo|marquee|customer|brand/i.test(context) ? nameFromFile(src) : null);
    const key = name ? nameKey(name) : "";
    if (name && key.length >= 2 && key !== provider && !logos.has(key)) logos.set(key, { name, key });
  });
  return { stories: [...stories.values()], logos: [...logos.values()] };
}

/**
 * Finds the customer's own site on a case-study page. Only a link whose domain
 * name also appears in the story's slug counts, so partners and press links
 * on the same page cannot be mistaken for the customer.
 */
export function customerSiteFromStory(html: string, storyUrl: string, slug: string) {
  const $ = load(html);
  $("script,style,nav,footer,header").remove();
  const providerDomain = getDomain(new URL(storyUrl).hostname);
  const flatSlug = nameKey(slug);
  const title = $("title").first().text().replace(/\s+/g, " ").trim().slice(0, 280);
  let best: { domain: string; label: string } | null = null;
  $("a[href^='http']").each((_, el) => {
    const domain = companyDomain($(el).attr("href")!);
    if (!domain || domain === providerDomain || NOISE_DOMAINS.has(domain)) return;
    const label = nameKey(domain.split(".")[0]);
    const core = label.replace(/^(?:get|try|use|join|go|with)(?=.{3})|(?<=.{3})(?:hq|app|ai|labs|inc|io)$/g, "");
    const matches = [label, core].some((value) => value.length >= 3 && slugMentions(slug, flatSlug, value));
    if (matches && (!best || label.length > best.label.length)) best = { domain, label };
  });
  return { domain: (best as { domain: string } | null)?.domain ?? null, title };
}

function slugMentions(slug: string, flatSlug: string, value: string) {
  if (flatSlug === value) return true;
  const tokens = slug.split("-");
  for (let start = 0; start < tokens.length; start++) {
    let joined = "";
    for (let end = start; end < Math.min(tokens.length, start + 4); end++) {
      joined += tokens[end];
      if (nameKey(joined) === value) return true;
    }
  }
  return false;
}

export type IndexedCompany = { id: number; name: string; website: string | null };
export type Resolution = { companyId: number | null; resolution: string; confidence: number };

/**
 * Ties a published customer to an indexed company.
 *  domain         the story links to the company's own site
 *  name           the name is unique and the company owns that exact domain label
 * Everything else stays unlinked with a reason. Startups reuse short names, so
 * a bare name match is not evidence of identity.
 */
export function companyResolver(companies: IndexedCompany[]) {
  const byDomain = new Map<string, IndexedCompany[]>();
  const byName = new Map<string, IndexedCompany[]>();
  const push = (map: Map<string, IndexedCompany[]>, key: string, company: IndexedCompany) => {
    const group = map.get(key);
    if (group) group.push(company); else map.set(key, [company]);
  };
  for (const company of companies) {
    const domain = companyDomain(company.website);
    if (domain) push(byDomain, domain, company);
    push(byName, nameKey(company.name), company);
  }
  const ownsName = (company: IndexedCompany, key: string) => {
    const domain = companyDomain(company.website);
    return Boolean(domain && (nameKey(domain.split(".")[0]) === key || nameKey(domain) === key));
  };
  // The index may list one company under several names or domains (a former name, a new address): that is still one company.
  const distinct = (list: IndexedCompany[]) => [...new Map(list.map((company) => [company.id, company])).values()];
  return (mention: { kind: string; key: string; domain: string | null }): Resolution => {
    const story = mention.kind === "case_study";
    if (mention.domain) {
      const matches = distinct(byDomain.get(mention.domain) ?? []);
      if (matches.length === 1) return { companyId: matches[0].id, resolution: "domain", confidence: 0.95 };
      return { companyId: null, resolution: matches.length ? "ambiguous_domain" : "not_indexed", confidence: 0 };
    }
    const named = byName.get(mention.key) ?? [];
    if (!named.length) return { companyId: null, resolution: "not_indexed", confidence: 0 };
    const owners = distinct(named.filter((company) => ownsName(company, mention.key)));
    if (owners.length === 1 && mention.key.length >= 3) return { companyId: owners[0].id, resolution: "name", confidence: story ? 0.85 : 0.7 };
    return { companyId: null, resolution: distinct(named).length > 1 ? "ambiguous_name" : "unconfirmed_name", confidence: 0 };
  };
}
