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

  const images: PageImage[] = [];
  const rejected = new Set<string>(), icons: PageImage[] = [];
  $("img,svg[aria-label],[role=img][aria-label]").each((_, el) => {
    const node = $(el);
    const src = node.attr("src") ?? node.attr("data-src") ?? "";
    const alt = node.attr("alt") ?? node.attr("aria-label");
    const context = `${src} ${node.attr("class") ?? ""} ${node.parents().slice(0, 4).map((__, parent) => $(parent).attr("class") ?? "").get().join(" ")}`;
    const name = cleanName(alt) ?? (src && /logo|marquee|customer|brand/i.test(context) ? nameFromFile(src) : null);
    const key = name ? nameKey(name) : "";
    if (!name || key.length < 2 || key === provider) return;
    // Where the image sits: icons in one list share it, a customer's logo above that list does not.
    const place = [el, ...node.parents().slice(0, 3).toArray()].map((part) => `${$(part).prop("tagName")}.${$(part).attr("class") ?? ""}`).join(">");
    if (/\bintegrations?[-_/]/i.test(src) && !/\/(?:clients?|customers?)\//i.test(src)) rejected.add(key);
    else (ICON.test(alt ?? "") && !/\blogo\b/i.test(alt ?? "") ? icons : images).push({ el, name, key, place });
  });
  // Beside real logos an "icon" is a drawing or a step; some pages call every customer logo one.
  if (new Set(images.map((image) => image.key)).size >= MIN_LOGO_ROW) for (const icon of icons) rejected.add(icon.key);
  else images.push(...icons);
  // Each image is judged by the smallest box around it that holds a row's worth of names.
  const within = new Map<unknown, Map<string, PageImage>>();
  for (const image of images) $(image.el as never).parents().each((_, parent) => {
    const names = within.get(parent) ?? new Map<string, PageImage>();
    if (!names.has(image.key)) names.set(image.key, image);
    within.set(parent, names);
  });
  const judged = images.map((image) => {
    const row = $(image.el as never).parents().toArray().map((parent) => within.get(parent)!).find((names) => names.size >= MIN_LOGO_ROW);
    return { image, listed: Boolean(row) && inToolList(image, [...row!.values()]) };
  });
  // A slot that holds tools in one story card holds them in the next, however few that card shows.
  const toolPlaces = new Set(judged.filter(({ image, listed }) => listed && isKnownTool(image)).map(({ image }) => image.place));
  for (const { image, listed } of judged) {
    if (listed || NOT_A_CUSTOMER.test(image.name) || (isKnownTool(image) && toolPlaces.has(image.place))) rejected.add(image.key);
    else if (!logos.has(image.key)) logos.set(image.key, { name: image.name, key: image.key });
  }
  // A name that is also shown among the customers stays one.
  for (const key of logos.keys()) rejected.delete(key);
  return { stories: [...stories.values()], logos: [...logos.values()], rejected: [...rejected] };
}

type PageImage = { el: unknown; name: string; key: string; place: string };
const isKnownTool = (image: PageImage) => NOT_A_CUSTOMER.test(image.name) || CONNECTED_APP.test(image.name);

/**
 * Whether an image on a customer page belongs to a list of what the vendor works with. With a product
 * in it, a row at least half tools is one: its tools go, and every name laid out like them. With no
 * product, it takes a row made mostly of known apps, since those can be customers too.
 */
function inToolList(image: PageImage, row: PageImage[]) {
  const tools = row.filter(isKnownTool);
  if (!row.some((other) => NOT_A_CUSTOMER.test(other.name))) return tools.length >= 4 && tools.length * 4 >= row.length * 3;
  return tools.length * 2 >= row.length && (isKnownTool(image) || tools.some((tool) => tool.place === image.place));
}

/** Headings over logo rows that show something other than customers. */
const NOT_CUSTOMERS = /integrat|connect(?:s|ed)? (?:to|with)|works? with|plugs? into|compatib|investor|backed by|funded by|featured (?:in|on)|as seen|in the (?:news|press)|press|partner|award|certifi|complian|recogni[sz]ed|supported (?:models|platforms)|data sources|(?:built|created|founded|made)\b[^.]{0,40}\bby\b[^.]{0,40}\bfrom/i;
/** Products and protocols, never customers: one of these in a row means the row lists integrations or features. */
const NOT_A_CUSTOMER = /^(?:saml|scim|openid|oidc|oauth|adfs|sso|mcp|cli|api|sdk|crm|ats|scheduling|analytics|gmail|outlook|google ?(?:sheets|calendar|drive|docs|ads|analytics|cloud|meet)|(?:microsoft )?(?:azure|teams|excel)|postgres(?:ql)?|mysql|sql server|mongodb atlas|bigquery|(?:amazon )?(?:redshift|s3)|apache[ -].+|power ?bi|opentelemetry|dbt|kubernetes|terraform|python|javascript|typescript|react(?: app)?|node\.?js|claude(?: code)?|chatgpt|codex|(?:google )?gemini|facebook ads|aws (?:lambda|fargate|rds)|amazon (?:rds|aurora|bedrock|dynamodb|kinesis).*|google cloud run|google adk|.+ (?:sdk|cli)|https? webhook|webhook|knowledge base|web search|(?:google |microsoft )?(?:sharepoint|onedrive|word)|google search console|google bigquery)$/i;
/** Apps that data and support tools read from. One can be a customer; a row made mostly of them lists what the tool connects to. */
const CONNECTED_APP = /^(?:salesforce|hubspot|klaviyo|intercom|mailchimp|zendesk|pipedrive|shopify|stripe|slack|marketo|jira|notion|airtable|quickbooks|netsuite|github|snowflake|databricks|confluence|clickup|asana|trello|monday|linear|zoho|attio|freshdesk|zapier|openai|anthropic|mistral|perplexity|groq|cohere|langchain|google|microsoft|amazon|aws|vercel|cloudflare|render|railway|netlify|supabase|mongodb|mariadb|singlestore|motherduck|clickhouse|elastic|redis|airbyte|dagster|okta|sendgrid|chargebee|rillet|campfire|zoom|docker|superset|whatsapp|telegram|mattermost|duckdb|ollama|deepgram|smartsheet)\b/i;
/** Icons and portraits by their own description. */
const ICON = /\b(?:icon|avatar|headshot)\W*$/i;
/** Images that are drawings, people or interface parts by their own description. */
const NOT_A_LOGO = /\b(?:image|photo|picture|screenshot|illustration|icon|avatar|portrait|headshot|badge)\b/i;
const MIN_LOGO_ROW = 5;

/**
 * Customer logos on a homepage. A homepage holds many images, so only a logo
 * row counts: a tight group of named images with next to no text of its own,
 * whose heading does not say it shows something else. `rejected` holds the names
 * in rows that show something else, so that ones stored earlier can be removed.
 */
export function extractHomepageLogos(html: string, pageUrl: string, providerName: string): { logos: Logo[]; rejected: string[] } {
  const $ = load(html);
  $("script,style,noscript,nav,footer,header,form,[role=navigation],[role=contentinfo]").remove();
  const own = new Set([nameKey(providerName), nameKey((getDomain(new URL(pageUrl).hostname) ?? "").split(".")[0])]);
  const text = (node: Parameters<typeof $>[0]) => $(node).text().replace(/\s+/g, " ").trim();
  const rows = new Map<unknown, Logo[]>();
  const logosIn = (node: Parameters<typeof $>[0]) => {
    const known = rows.get(node);
    if (known) return known;
    const found = new Map<string, Logo>();
    $(node).find("img,svg[aria-label],[role=img][aria-label]").each((_, el) => {
      const src = $(el).attr("src") ?? $(el).attr("data-src") ?? "";
      const alt = $(el).attr("alt") ?? $(el).attr("aria-label") ?? "";
      if (NOT_A_LOGO.test(alt)) return;
      const name = cleanName(alt) ?? (/logo/i.test(`${src} ${alt}`) ? nameFromFile(src) : null);
      const key = name ? nameKey(name) : "";
      if (name && key.length >= 2 && !own.has(key)) found.set(key, found.get(key) ?? { name, key });
    });
    const logos = [...found.values()];
    rows.set(node, logos);
    return logos;
  };
  const result = new Map<string, Logo>(), seen = new Set<unknown>(), rejected = new Set<string>();
  $("img,svg[aria-label],[role=img][aria-label]").each((_, el) => {
    // The smallest box around this image that holds a row's worth of names.
    const row = $(el).parents().toArray().find((parent) => seen.has(parent) || logosIn(parent).length >= MIN_LOGO_ROW);
    if (!row || seen.has(row)) return;
    seen.add(row);
    const logos = logosIn(row);
    const reject = () => logos.forEach((logo) => rejected.add(logo.key));
    if (text(row).length > logos.length * 20) return;
    if (logos.some((logo) => NOT_A_CUSTOMER.test(logo.name))) return reject();
    const apps = logos.filter((logo) => CONNECTED_APP.test(logo.name)).length;
    if ((apps >= 4 && apps * 2 >= logos.length) || NOT_CUSTOMERS.test(text(row))) return reject();
    const section = $(row).parents().toArray().find((parent) => text(parent).length > text(row).length + 3);
    const whole = section ? text(section) : "";
    // Only the words just before the row can be its heading; a long section is the rest of the page.
    const before = section ? $(row).parentsUntil(section).addBack().prevAll().toArray().map(text).join(" ") : "";
    if (NOT_CUSTOMERS.test(before.slice(-160)) || (whole.length < 200 && NOT_CUSTOMERS.test(whole))) return reject();
    for (const logo of logos) result.set(logo.key, result.get(logo.key) ?? logo);
  });
  for (const key of result.keys()) rejected.delete(key);
  return { logos: [...result.values()], rejected: [...rejected] };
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
