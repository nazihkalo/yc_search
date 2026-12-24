import { load, type CheerioAPI } from "cheerio";

import { companyDomain } from "./company-discovery/extract";

// What a company's homepage says about it in its own tags, links and structured data. No model and no database, so it can be tested.
// Every rule prefers leaving a field empty to filling it with another company's details.

export type SiteProfile = {
  description: string | null; location: string | null; foundedYear: number | null;
  linkedinUrl: string | null; xUrl: string | null; githubUrl: string | null; youtubeUrl: string | null; careersUrl: string | null;
};
type Social = "linkedin" | "x" | "github" | "youtube";

const JUNK_DESCRIPTION = /(just another wordpress site|^home$|^welcome|lorem ipsum|coming soon|domain (is )?for sale|cookies?|javascript|enable js|403 forbidden|access denied|page not found|default description|^website$)/i;

function describe($: CheerioAPI): string | null {
  const candidates = [$('meta[property="og:description"]').attr("content"), $('meta[name="description"]').attr("content"), $('meta[name="twitter:description"]').attr("content")];
  for (const raw of candidates) {
    const text = (raw ?? "").replace(/[✓✔✅★☆➽►▶➤»|]+/g, " ").replace(/\s+/g, " ").trim();
    if (text.length < 25 || JUNK_DESCRIPTION.test(text)) continue;
    return text.length > 280 ? `${text.slice(0, 277).replace(/\s+\S*$/, "")}…` : text;
  }
  return null;
}
/** The company's own description of itself, from og/twitter/meta description tags. */
export const extractSiteDescription = (html: string) => describe(load(html.slice(0, 300_000)));

const label = (domain: string) => domain.split(".")[0].toLowerCase();
const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A company's site may move from acme.com to acme.io. A different name means it was sold, parked or replaced, so the page describes someone else. */
export function isSameSite(website: string, finalUrl: string) {
  const [from, to] = [companyDomain(website), companyDomain(finalUrl)];
  return Boolean(from && to && (from === to || label(from) === label(to)));
}

/** Site builders and themes ship links to their own accounts. */
const BUILDERS = new Set(["wix", "wixcom", "shopify", "squarespace", "webflow", "framer", "framerjs", "wordpress", "wordpressdotcom", "godaddy", "elementor", "hubspot", "weebly", "yourcompany", "company", "example", "username"]);
const RESERVED: Record<Social, RegExp> = {
  linkedin: /^$/, youtube: /^$/,
  x: /^(share|intent|home|hashtag|search|i|login|settings|explore)$/i,
  github: /^(features|login|join|sponsors|marketplace|orgs|topics|about|pricing|apps|search|site|settings|enterprise|collections)$/i,
};

/** The account a link points to, in one form per account, or null when it is a share button, a post or a person. */
export function socialAccount(href: string): { kind: Social; handle: string; url: string } | null {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase(), parts = url.pathname.split("/").filter(Boolean);
  const account = (kind: Social, handle: string | undefined, to: (handle: string) => string) =>
    handle && /^[\p{L}\p{N}@%._&'-]{2,100}$/u.test(handle) && !RESERVED[kind].test(handle) ? { kind, handle: handle.replace(/^@/, ""), url: to(handle) } : null;
  if (/(^|\.)linkedin\.com$/.test(host)) return /^(company|school)$/i.test(parts[0] ?? "") ? account("linkedin", parts[1], (handle) => `https://www.linkedin.com/${parts[0].toLowerCase()}/${handle}`) : null;
  if (/^(www\.|mobile\.)?(x|twitter)\.com$/.test(host)) return parts.length === 1 ? account("x", parts[0].replace(/^@/, ""), (handle) => `https://x.com/${handle}`) : null;
  if (/^(www\.)?github\.com$/.test(host)) return account("github", parts[0], (handle) => `https://github.com/${handle}`);
  if (/^(www\.|m\.)?youtube\.com$/.test(host)) {
    if (parts[0]?.startsWith("@")) return account("youtube", parts[0], (handle) => `https://www.youtube.com/${handle}`);
    return /^(c|channel|user)$/.test(parts[0] ?? "") ? account("youtube", parts[1], (handle) => `https://www.youtube.com/${parts[0]}/${handle}`) : null;
  }
  return null;
}

/** The company's own account among those a page links to: the one named like it, else the only one there is. */
function ownAccount(kind: Social, hrefs: string[], names: string[]) {
  const accounts = new Map(hrefs.flatMap((href) => { const found = socialAccount(href); return found?.kind === kind ? [[found.url.toLowerCase(), found] as const] : []; }));
  const own = names.filter((name) => name.length >= 3);
  const list = [...accounts.values()].filter(({ handle }) => !BUILDERS.has(squash(handle)) || own.includes(squash(handle)));
  const named = list.find(({ handle }) => own.some((name) => squash(handle) === name)) ?? list.find(({ handle }) => own.some((name) => squash(handle).startsWith(name) || (squash(handle).length >= 4 && name.startsWith(squash(handle)))));
  // GitHub links are often to a library the page mentions, so a lone one must be named like the company.
  return (named ?? (list.length === 1 && kind !== "github" ? list[0] : null))?.url ?? null;
}

type Node = Record<string, unknown>;
/** Organizations a page declares in schema.org data, skipping any declared for another website. */
function organizations($: CheerioAPI, domain: string): Node[] {
  const found: Node[] = [];
  const visit = (value: unknown, depth = 0) => {
    if (depth > 6 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
    const node = value as Node;
    if ([node["@type"]].flat().some((type) => /(Organization|Corporation|LocalBusiness)$/.test(String(type)))) {
      const site = typeof node.url === "string" && /^https?:/.test(node.url) ? companyDomain(node.url) : null;
      if (!site || label(site) === label(domain)) found.push(node);
      return; // whatever it holds inside is a parent, a member or a customer
    }
    visit(node["@graph"], depth + 1); visit(node.publisher, depth + 1); visit(node.about, depth + 1); visit(node.mainEntity, depth + 1);
  };
  $('script[type="application/ld+json"]').each((_, element) => { try { visit(JSON.parse($(element).text())); } catch { /* invalid JSON is common */ } });
  return found;
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
function text(value: unknown): string {
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  return value && typeof value === "object" && !Array.isArray(value) ? text((value as Node).name) : "";
}
/** "City, Region, Country" from a schema.org address. Written-out street addresses are left alone. */
export function addressLocation(value: unknown): string | null {
  const address = [value].flat()[0] as Node | undefined;
  if (!address || typeof address !== "object") return null;
  const code = text(address.addressCountry);
  let country = code;
  if (/^[A-Z]{2}$/i.test(code)) { try { country = countryNames.of(code.toUpperCase()) ?? code; } catch { /* keep the code */ } }
  if (/^(USA|U\.S\.A?\.?|(the )?united states of america)$/i.test(country)) country = "United States";
  const city = text(address.addressLocality), parts = [city, text(address.addressRegion), country].filter((part) => part && part.length <= 60 && !/[{}<>\[\]]/.test(part));
  const unique = parts.filter((part, index) => parts.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index);
  return unique.length && /\p{L}{2}/u.test(unique.join("")) ? unique.join(", ") : null;
}
function foundingYear(value: unknown, now: Date): number | null {
  const year = Number(/^\s*(\d{4})(?!\d)/.exec(String(value ?? ""))?.[1]);
  return year >= 1600 && year <= now.getUTCFullYear() ? year : null;
}

const HIRING_HOSTS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|bamboohr\.com|smartrecruiters\.com|recruitee\.com|teamtailor\.com|personio\.(com|de)|breezy\.hr|rippling\.com|myworkdayjobs\.com|join\.com)$/i;
const HIRING_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:(?:about|about-us|company)\/)?(?:careers?|jobs|join-us|work-with-us|we-are-hiring|open-positions)\/?$/i;

/** Reads a homepage. `finalUrl` is where the website led after redirects; see isSameSite. */
export function extractSiteProfile(html: string, finalUrl: string, name: string, now = new Date()): SiteProfile {
  const $ = load(html), domain = companyDomain(finalUrl) ?? "";
  const hrefs = $("a[href]").map((_, element) => { try { return new URL($(element).attr("href")!, finalUrl).href; } catch { return ""; } }).get().filter((href) => /^https?:/.test(href));
  const orgs = organizations($, domain), first = <T>(read: (org: Node) => T | null) => { for (const org of orgs) { const value = read(org); if (value) return value; } return null; };
  const links = [...orgs.flatMap((org) => [org.sameAs].flat().filter((item): item is string => typeof item === "string")), ...hrefs];
  const names = [...new Set([squash(name), squash(label(domain))])], own = (kind: Social) => ownAccount(kind, links, names);
  const careers = hrefs.map((href) => new URL(href)).find((url) => (companyDomain(url.href) === domain && (HIRING_PATH.test(url.pathname) || /^(careers|jobs)\./i.test(url.hostname))) || (HIRING_HOSTS.test(url.hostname) && url.pathname.length > 1));
  if (careers) careers.hash = careers.search = "";
  return {
    description: describe($), location: first((org) => addressLocation(org.address)), foundedYear: first((org) => foundingYear(org.foundingDate, now)),
    linkedinUrl: own("linkedin"), xUrl: own("x"), githubUrl: own("github"), youtubeUrl: own("youtube"), careersUrl: careers?.href ?? null,
  };
}
