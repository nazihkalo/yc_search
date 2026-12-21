import { load } from "cheerio";

import { extractVendorMentionsFromMarkdown, getVendorCandidateRejectionReason, getVendorEvidenceRejectionReason, normalizeVendorName, type VendorMention } from "../vendor-intelligence";

// How companies' vendor lists changed over time. Archived copies of their subprocessor
// pages come from the Wayback Machine and go through the same deterministic extractor
// as today's pages; scripts/stack-history.ts collects and loads them.

export type Capture = { timestamp: string; original: string };

/** Archive copies are kept from this year on. */
export const HISTORY_SINCE = "2020";

/** The last capture in each quarter since HISTORY_SINCE, oldest first. */
export function quarterly(rows: Capture[]) {
  const byQuarter = new Map<string, Capture>();
  for (const row of rows) {
    if (row.timestamp.slice(0, 4) < HISTORY_SINCE) continue;
    byQuarter.set(`${row.timestamp.slice(0, 4)}Q${Math.floor((Number(row.timestamp.slice(4, 6)) - 1) / 3) + 1}`, row);
  }
  return [...byQuarter.values()];
}

/**
 * The quarters to read, given a reader for one quarter's vendor list. Reads the first and last, then the middle
 * of any stretch whose two ends disagree. A stretch whose ends agree is taken as unchanged, so a stable page costs
 * two reads; a vendor added and dropped again inside such a stretch is missed.
 */
export async function bisectQuarters<T>(count: number, read: (index: number) => Promise<T>, same: (a: T, b: T) => boolean, maxReads: number) {
  const results = new Map<number, T>();
  const get = async (index: number) => {
    if (!results.has(index)) results.set(index, await read(index));
    return results.get(index)!;
  };
  const split = async (lo: number, hi: number): Promise<void> => {
    if (hi - lo <= 1 || results.size >= maxReads) return;
    if (same(await get(lo), await get(hi))) return;
    const mid = Math.floor((lo + hi) / 2);
    await get(mid);
    await split(lo, mid);
    await split(mid, hi);
  };
  if (count) { await get(count - 1); await get(0); await split(0, count - 1); }
  return results;
}

/**
 * HTML to the markdown the extractor reads. Tables become "| a | b |" rows and list items "- " bullets,
 * as the pipeline's own converter writes them: the extractor's list parsers look for those shapes.
 */
export function pageMarkdown(html: string) {
  const $ = load(html);
  $("script,style,noscript,nav,footer,aside,svg").remove();
  $("tr").each((_, row) => {
    const cells = $(row).children("th,td").map((__, cell) => $(cell).text().replace(/\s+/g, " ").trim()).get();
    $(row).replaceWith(`\n| ${cells.join(" | ")} |\n`);
  });
  $("h1,h2,h3,h4").each((_, el) => { $(el).prepend(`\n${"#".repeat(Number(el.tagName.slice(1)))} `); });
  $("li").each((_, el) => { $(el).prepend("\n- "); });
  $("a[href]").each((_, anchor) => { const a = $(anchor); a.replaceWith(`[${a.text()}](${a.attr("href")})`); });
  $("p,h1,h2,h3,h4,li,div,br,section,article").each((_, el) => { $(el).append("\n"); });
  return $("body").text().split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

export const tableRows = (markdown: string) => markdown.split("\n").filter((line) => line.startsWith("|")).length;

/** The pipeline's deterministic path: extract, reject, drop self-mentions, keep the best mention per name. */
export function historyMentions(markdown: string, pageUrl: string, company: string) {
  const self = normalizeVendorName(company);
  const best = new Map<string, VendorMention>();
  for (const mention of extractVendorMentionsFromMarkdown(markdown, pageUrl, "wayback_trust")) {
    if (!["subprocessor", "disclosed_vendor"].includes(mention.relationshipType)) continue;
    if (getVendorCandidateRejectionReason(mention.rawName) || getVendorCandidateRejectionReason(mention.canonicalName) || getVendorEvidenceRejectionReason(mention)) continue;
    if (mention.normalizedName === self) continue;
    const existing = best.get(mention.normalizedName);
    if (!existing || mention.confidence > existing.confidence) best.set(mention.normalizedName, mention);
  }
  return [...best.values()];
}

/** Fewer vendors than this and a copy is an empty shell, a redirect or a different page. */
export const MIN_VENDORS = 3;

/**
 * Whether a copy's vendor list can stand for the page at that date. A copy with many table rows that yields few
 * vendors is a table the extractor misread (LivePerson's 2020 page: 62 rows, 3 vendors), not a short list.
 */
export function isReliable(copy: { vendors: number; tableRows: number | null }) {
  if (copy.vendors < MIN_VENDORS) return false;
  if (copy.tableRows !== null && copy.tableRows >= 10 && copy.vendors < copy.tableRows / 4) return false;
  return true;
}
