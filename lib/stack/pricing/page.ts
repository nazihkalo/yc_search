import { createHash } from "node:crypto";

import { load } from "cheerio";
import { getDomain } from "tldts";

// Turns a pricing page into plain lines a price can be quoted from, and finds the
// other pricing pages it links to.

const DROP = "script,style,noscript,svg,iframe,template,nav,footer,form select,[role=navigation]";
const BLOCK = /^(address|article|aside|blockquote|dd|div|dl|dt|fieldset|figure|form|h[1-6]|header|hr|li|main|ol|p|pre|section|table|tbody|thead|tr|ul|button|label|br|option)$/;
export const MONEY = /(?:US\$|[$€£¥₹]|\b(?:USD|EUR|GBP)\b)\s?\d|\d\s?(?:[$€£¥]|USD\b|EUR\b|GBP\b)|\d\s?¢|\b\d+(?:\.\d+)?\s?%\s?(?:\+(?!\s?(?:off|cheaper|less|savings?)\b)|per\b|of\b)|\bprice\w*\s*[=:]\s*\d/i;
const PRICE_TALK = /\bfree\b|contact (?:us|sales)|custom pricing|talk to (?:us|sales)|get a (?:quote|demo)|request (?:a )?(?:quote|pricing)|let'?s talk/i;

/** As the page has them, before prices split over several boxes are put together. */
export function rawLines(html: string) {
  const $ = load(html);
  $(DROP).remove();
  // A struck-out price is an old one: say so, or it reads as a second price.
  $("s,del,strike,[class*=line-through]").each((_, el) => { const text = $(el).text().trim(); $(el).replaceWith(text ? ` (was ${text}) ` : " "); });
  let out = "";
  const walk = (nodes: ReturnType<typeof $>[0][] | ArrayLike<unknown>) => {
    for (const node of Array.from(nodes) as { type: string; name?: string; data?: string; children?: unknown[] }[]) {
      if (node.type === "text") {
        // Two figures in neighbouring elements ("12" monthly, "9" yearly) are two numbers, not 129.
        if (/\d$/.test(out) && /^\d/.test(node.data ?? "")) out += " ";
        out += node.data; continue;
      }
      if (node.type !== "tag" || !node.name) continue;
      const cell = node.name === "td" || node.name === "th", block = BLOCK.test(node.name);
      if (block) out += "\n";
      walk(node.children ?? []);
      out += cell ? " | " : block ? "\n" : "";
    }
  };
  walk($("body").get());
  const lines = out.split("\n").map((line) => line.replace(/[\s\u200b\u00a0]+/g, " ").replace(/^(\| )+|( \|)+ ?$/g, "").trim()).filter((line) => line && line !== "|");
  // Phone and desktop copies of one block repeat it word for word; keep the first of neighbouring repeats.
  return lines.filter((line, index) => line !== lines[index - 1]);
}
export const pageLines = (html: string) => joinPrices(rawLines(html));

/** Some pages give the sign, the figure and "/mo" a box each. Apart, none of the three reads as a price. */
export function joinPrices(lines: string[]) {
  const joined: string[] = [];
  let split = false; // the last line is a price put together here
  for (const line of lines) {
    const last = joined.at(-1) ?? "";
    if (/^\+?(?:US)?[$€£¥₹]$/.test(last) && /^\d[\d,]*(?:\.\d+)?[kKmM]?(?![\w{.,]|\s?\d)/.test(line)) { joined[joined.length - 1] = last + line; split = true; }
    else if (split && /^[.,]\d{2}$/.test(line)) joined[joined.length - 1] = last + line;
    else { if (split && /^\/\s?[a-z]/i.test(line)) joined[joined.length - 1] = last + line; else joined.push(line); split = false; }
  }
  return joined;
}

/** The lines of a page's plain-text copy ("/pricing.md"), which many vendors publish with every volume step written out. */
export function plainLines(text: string) {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\]\([^)]*\)/g, "]").split("\n")
    .filter((line) => !/^[\s|:-]*$/.test(line)).map((line) => line.replace(/\*\*|`/g, "").replace(/[\s\u200b\u00a0]+/g, " ").replace(/^(\| )+|( \|)+ ?$/g, "").trim()).filter(Boolean);
}
const figures = (lines: string[], pattern: RegExp) => new Set(lines.flatMap((line) => (MONEY.test(line) ? [...line.matchAll(pattern)].map((match) => Number(match[1].replace(/,/g, ""))) : [])).filter((value) => value > 0));
const FIGURE = /(\d[\d,]*(?:\.\d+)?)/g, PRICE = /[$€£¥₹]\s?(\d[\d,]*(?:\.\d+)?)/g;
/**
 * The plain-text copy is read in the page's place only when it repeats every price on
 * the page and clearly adds more. Many copies leave prices out, and some are lists of
 * hundreds of regional prices no reader gets through.
 */
export function isFuller(copy: string[], page: string[]) {
  const said = figures(copy, FIGURE), printed = figures(page, PRICE);
  return said.size >= 2 && said.size <= 120 && [...printed].every((price) => said.has(price)) && said.size >= figures(page, FIGURE).size * 1.25;
}

export const hasMoney = (lines: string[]) => lines.some((line) => MONEY.test(line));
export const talksPrice = (lines: string[]) => hasMoney(lines) || lines.some((line) => PRICE_TALK.test(line));

/** Changes only when something about price does, so a new blog teaser on the page costs no model call. */
export function priceHash(lines: string[]) {
  const kept = [...new Set(lines.filter((line) => MONEY.test(line) || PRICE_TALK.test(line) || /\d[\d,.]*\s?[kKmM]?\+?\s?(?:users?|seats?|credits?|tokens?|events?|emails?|GB|TB|MAUs?|requests?|minutes?|members?)\b/.test(line)))].sort();
  return createHash("sha256").update(kept.join("\n")).digest("hex");
}

/** A long page cut down to the lines around its prices, in page order. */
export function condense(lines: string[], maxChars = 48_000, around = 14) {
  if (lines.reduce((sum, line) => sum + line.length + 1, 0) <= maxChars) return lines.join("\n").toWellFormed();
  for (let window = around; window >= 2; window -= 3) {
    const keep = new Set<number>();
    lines.forEach((line, index) => { if (MONEY.test(line)) for (let i = Math.max(0, index - window); i <= Math.min(lines.length - 1, index + Math.ceil(window / 2)); i++) keep.add(i); });
    const kept = [...keep].sort((a, b) => a - b).map((index) => lines[index].slice(0, 600));
    if (window - 3 < 2 || kept.reduce((sum, line) => sum + line.length + 1, 0) <= maxChars) return kept.join("\n").slice(0, maxChars).toWellFormed();
  }
  return "";
}

const PRICE_PATH = /(^|[/-])(pricing|prices|price-list|plans|plans-pricing|plans-and-pricing|pricing-plans)([/.-]|$)/i;
const NOT_PRICES = /\/(blog|news|press|resources|customers|compare|vs|glossary|legal|events|webinars?|careers|community|learn|guides?|templates?|changelog|help)(\/|$)|support|quote|estimat|allotment|calculator|faq|login|sign-?up|checkout|archive|dynamic-pricing|pricing-strateg|price-optimi/i;
// "/de/pricing": the same page in another language. English copies are kept.
const OTHER_LOCALE = /^\/(?:intl\/|l\/)?(?!(?:en|us|ai|io)(?:[-_/]|$))(?:[a-z]{2}|fil)(?:[-_][a-z]{2,4})?\//i;

/** Links to pricing pages on the same site, the shortest address first. */
export function pricingLinks(html: string, pageUrl: string, domains: string[]) {
  const $ = load(html), here = new URL(pageUrl), found = new Map<string, number>();
  const clean = (url: URL) => `${url.origin}${url.pathname.replace(/\/$/, "")}`;
  $("a[href]").each((_, el) => {
    let url: URL;
    try { url = new URL($(el).attr("href")!, here); } catch { return; }
    if (!/^https?:$/.test(url.protocol) || !domains.includes(getDomain(url.hostname) ?? "")) return;
    if (!PRICE_PATH.test(url.pathname) || NOT_PRICES.test(url.pathname) || OTHER_LOCALE.test(url.pathname) || clean(url) === clean(here)) return;
    const depth = url.pathname.split("/").filter(Boolean).length;
    found.set(clean(url), Math.min(found.get(clean(url)) ?? 99, depth));
  });
  return [...found].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).map(([url]) => url);
}
export const looksLikePricing = (url: string) => PRICE_PATH.test(new URL(url).pathname) && !/\/(blog|press|news)\//i.test(url);
