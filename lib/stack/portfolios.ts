import { load, type CheerioAPI } from "cheerio";
import { getDomain } from "tldts";

import { companyDomain } from "../company-discovery/extract";
import { cleanName, nameKey } from "./extract";

export type Member = { name: string; website: string | null; rank: number | null; detailUrl: string | null };
export type CompanySource = {
  id: string;
  title: string;
  kind: "portfolio" | "ranking";
  url: string;
  parse: (html: string, url: string) => Member[];
  /** Detail-page prefix to read from the sitemap when the index lazy-loads. */
  sitemapPrefix?: string;
  /** Fail instead of importing a truncated page when the site layout changes. */
  minimum: number;
  year?: number;
};

const member = (name: string | null | undefined, website: string | null, detailUrl: string | null = null, rank: number | null = null): Member | null => {
  const clean = name?.replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;/g, "'").replace(/\s*\*+$/, "").replace(/\s+/g, " ").trim();
  if (!clean || clean.length > 120) return null;
  let site: string | null = null;
  if (website) { try { const url = new URL(website); site = companyDomain(url.href) ? `${url.protocol}//${url.hostname}` : null; } catch { /* not a usable site */ } }
  return { name: clean, website: site, detailUrl, rank };
};
const present = (rows: Array<Member | null>) => rows.filter((row): row is Member => row !== null);
const json = (value: string) => { try { return JSON.parse(`"${value}"`) as string; } catch { return value; } };

/** Each card holds one external website link; `name` reads the card's title. */
const cards = (card: string, name: ($: CheerioAPI, el: Parameters<CheerioAPI>[0]) => string | undefined, link = "a[href^='http']") =>
  (html: string, url: string) => {
    const $ = load(html);
    const own = getDomain(new URL(url).hostname);
    return present($(card).toArray().map((el) => {
      const site = [...($(el).is(link) ? [el] : []), ...$(el).find(link).toArray()].map((a) => $(a).attr("href")!)
        .find((href) => { const domain = companyDomain(href); return domain && domain !== own; });
      return member(name($, el), site ?? null);
    }));
  };

/** The index names each company and links to a page that holds its website. */
const details = (prefix: string, name?: ($: CheerioAPI, el: Parameters<CheerioAPI>[0]) => string | undefined) =>
  (html: string, url: string) => {
    const $ = load(html);
    return present($("a[href]").toArray().map((el) => {
      let target: URL;
      try { target = new URL($(el).attr("href")!, url); } catch { return null; }
      if (target.origin !== new URL(url).origin || !target.pathname.startsWith(prefix)) return null;
      const slug = target.pathname.slice(prefix.length).replace(/\/$/, "");
      if (!slug || slug.includes("/")) return null;
      const label = name?.($, el)?.trim() || cleanName($(el).find("img[alt]").attr("alt")) || slug.split("-").map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" ");
      return member(label, null, `${target.origin}${target.pathname}`);
    }));
  };

function forbes(html: string) {
  const start = html.indexOf('"dataRows":[');
  if (start < 0) return [];
  // Balance brackets rather than regex the array: rows nest objects.
  const from = start + '"dataRows":'.length;
  let depth = 0, quoted = false;
  for (let i = from; i < html.length; i++) {
    const char = html[i];
    if (quoted) { if (char === "\\") i++; else if (char === '"') quoted = false; continue; }
    if (char === '"') quoted = true;
    else if (char === "[" || char === "{") depth++;
    else if ((char === "]" || char === "}") && --depth === 0) {
      const rows = JSON.parse(html.slice(from, i + 1)) as Array<Record<string, unknown>>;
      return present(rows.map((row) => member(String(row.organizationName ?? row.name ?? ""), typeof row.webSite === "string" ? row.webSite : typeof row.website === "string" ? row.website : null,
        null, typeof row.rank === "number" && row.rank > 0 ? row.rank : null)));
    }
  }
  return [];
}

export const COMPANY_SOURCES: CompanySource[] = [
  { id: "forbes_ai50", title: "Forbes AI 50 2026", kind: "ranking", year: 2026, url: "https://www.forbes.com/lists/ai50/", parse: forbes, minimum: 40 },
  { id: "forbes_cloud100", title: "Forbes Cloud 100 2025", kind: "ranking", year: 2025, url: "https://www.forbes.com/lists/cloud100/", parse: forbes, minimum: 50 },
  { id: "a16z", title: "Andreessen Horowitz portfolio", kind: "portfolio", url: "https://a16z.com/portfolio/", minimum: 500,
    parse: (html) => present([...html.matchAll(/"title":"((?:[^"\\]|\\.)*)","socials":[\s\S]{0,2500}?"web":"((?:[^"\\]|\\.)*)"/g)].map((m) => member(json(m[1]), json(m[2])))) },
  { id: "accel", title: "Accel portfolio", kind: "portfolio", url: "https://www.accel.com/companies", minimum: 120,
    parse: (html) => present(html.replace(/\\"/g, '"').split('"_type":"company"').slice(1).map((chunk) => {
      const site = chunk.match(/"websiteUrl":"(https?:[^"]+)"/)?.[1];
      return site ? member(chunk.match(/"name":"([^"]+)","(?:second|short|slug)/)?.[1], site) : null;
    })) },
  { id: "kleiner", title: "Kleiner Perkins portfolio", kind: "portfolio", url: "https://www.kleinerperkins.com/partnerships", minimum: 150,
    parse: cards(".js-companies", ($, el) => $(el).find("h2").first().text()) },
  { id: "gv", title: "GV portfolio", kind: "portfolio", url: "https://www.gv.com/portfolio", minimum: 300,
    parse: cards(".company-name", ($, el) => $(el).find("p").first().text(), "a.link[href^='http']") },
  { id: "felicis", title: "Felicis portfolio", kind: "portfolio", url: "https://www.felicis.com/portfolio", minimum: 120,
    parse: (html) => { const $ = load(html); return present($("button[aria-controls^='company-detail']").toArray().map((el) =>
      member($(el).attr("aria-label"), $(`[id='${$(el).attr("aria-controls")}']`).find("a[href^='http']").toArray().map((a) => $(a).attr("href")!).find((href) => companyDomain(href)) ?? null))); } },
  { id: "8vc", title: "8VC portfolio", kind: "portfolio", url: "https://8vc.com/companies", minimum: 80,
    parse: cards("[role=listitem]", ($, el) => $(el).find("[fs-cmsfilter-field=name]").first().text()) },
  { id: "khosla", title: "Khosla Ventures portfolio", kind: "portfolio", url: "https://www.khoslaventures.com/portfolio", minimum: 60,
    parse: cards("a.company-card-wrapper", ($, el) => $(el).find(".back-company-title").first().text()) },
  { id: "menlo", title: "Menlo Ventures portfolio", kind: "portfolio", url: "https://menlovc.com/portfolio/", minimum: 5, sitemapPrefix: "/portfolio/", parse: details("/portfolio/") },
  { id: "craft", title: "Craft Ventures portfolio", kind: "portfolio", url: "https://www.craftventures.com/portfolio", minimum: 20,
    parse: cards(".tile-card", ($, el) => $(el).find("a[aria-label]").attr("aria-label")) },
  { id: "boldstart", title: "boldstart portfolio", kind: "portfolio", url: "https://www.boldstart.vc/portfolio", minimum: 20,
    parse: cards("a.company-row", ($, el) => $(el).find(".company-name").text()) },
  { id: "sequoia", title: "Sequoia Capital portfolio", kind: "portfolio", url: "https://www.sequoiacap.com/our-companies", minimum: 15, sitemapPrefix: "/companies/", parse: details("/companies/") },
  { id: "index", title: "Index Ventures portfolio", kind: "portfolio", url: "https://www.indexventures.com/companies/", minimum: 150,
    parse: (html) => present([...html.matchAll(/"@type": "ListItem", "position": \d+, "url": "([^"]+\/companies\/[^"]+)", "name": "((?:[^"\\]|\\.)*)"/g)].map((m) => member(json(m[2]), null, m[1]))) },
  { id: "usv", title: "Union Square Ventures portfolio", kind: "portfolio", url: "https://www.usv.com/companies/", minimum: 80, parse: details("/portfolio/company/") },
  { id: "generalcatalyst", title: "General Catalyst portfolio", kind: "portfolio", url: "https://www.generalcatalyst.com/portfolio", minimum: 60,
    parse: details("/companies/", ($, el) => $(el).find(".heading-style-h2").text()) },
  { id: "greylock", title: "Greylock portfolio", kind: "portfolio", url: "https://greylock.com/portfolio/", minimum: 60, parse: details("/portfolio/") },
  { id: "ivp", title: "IVP portfolio", kind: "portfolio", url: "https://www.ivp.com/portfolio/", minimum: 60, parse: details("/portfolio/") },
  { id: "radical", title: "Radical Ventures portfolio", kind: "portfolio", url: "https://radical.vc/portfolio/", minimum: 25, parse: details("/portfolio/") },
];

export function memberFromDetailUrl(detailUrl: string): Member {
  const slug = new URL(detailUrl).pathname.replace(/\/$/, "").split("/").pop()!;
  return { name: slug.split("-").map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" "), website: null, rank: null, detailUrl };
}

/** The company's own site on a portfolio detail page. Null rather than a guess. */
export function websiteFromDetail(html: string, detailUrl: string, name: string) {
  const $ = load(html);
  const own = getDomain(new URL(detailUrl).hostname);
  const key = nameKey(name);
  const links = $("a[href^='http']").toArray().map((el) => ({ href: $(el).attr("href")!, text: $(el).text().replace(/\s+/g, " ").trim().toLowerCase() }))
    .map((link) => ({ ...link, domain: companyDomain(link.href) })).filter((link) => link.domain && link.domain !== own);
  const pick = links.find(({ domain }) => {
    const label = nameKey(domain!.split(".")[0]);
    return label === key || (Math.min(label.length, key.length) >= 4 && (label.includes(key) || key.includes(label)));
  }) ?? links.find(({ text, domain }) => /^(?:visit )?website\b/.test(text) || text.startsWith(domain!));
  return pick ? `https://${new URL(pick.href).hostname}` : null;
}

export function dedupeMembers(members: Member[]) {
  const seen = new Map<string, Member>();
  for (const row of members) {
    const key = nameKey(row.name);
    if (!key) continue;
    const previous = seen.get(key);
    if (!previous || (!previous.website && row.website)) seen.set(key, row);
  }
  return [...seen.values()];
}
