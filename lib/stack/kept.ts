import { MAX_LOSS, sameVendor, type ListCopy } from "./switches";

// How many companies that listed a tool about two years ago still have it, read from archived vendor lists.
// Like a switch, a name that went from a list is not proof that a company stopped using it. Kept free of the database so it can be tested.

/** The two copies compared are as near to this far apart as the archive allows, and never outside the bounds. */
export const KEPT_DAYS = 730;
const KEPT_MIN_DAYS = 540, KEPT_MAX_DAYS = 1095;
/** A company whose newest copy is older than this says nothing about today. */
const RECENT_DAYS = 365;
/** A tool needs this many companies that listed it before its share is shown. */
export const KEPT_MIN_LISTED = 10;

export type Kept = { id: number; /** Companies that listed it about two years ago. */ listed: number; /** Those that still do, or have other evidence of it today. */ kept: number };
/** `all` adds up every tool, so one tool's share can be read against the usual one. */
export type KeptRates = { companies: number; all: { listed: number; kept: number }; tools: Kept[] };

const DAY = 86_400_000;

/** `current` holds the "company:tool" pairs with evidence today. */
export function keptRates(copies: ListCopy[], current: Set<string>, now = new Date()): KeptRates {
  const companies = new Map<number, Map<string, ListCopy[]>>();
  for (const copy of copies) {
    const pages = companies.get(copy.companyId) ?? new Map<string, ListCopy[]>();
    companies.set(copy.companyId, pages);
    pages.set(copy.pageUrl, [...(pages.get(copy.pageUrl) ?? []), copy]);
  }
  const tools = new Map<number, Kept>(), all = { listed: 0, kept: 0 };
  let counted = 0;
  for (const [companyId, pages] of companies) {
    const newest = [...pages.values()].map((page) => page.reduce((a, b) => (Date.parse(b.capturedAt) > Date.parse(a.capturedAt) ? b : a)));
    const before = newest.flatMap((after) => {
      const at = Date.parse(after.capturedAt);
      if (now.getTime() - at > RECENT_DAYS * DAY) return [];
      const age = (copy: ListCopy) => (at - Date.parse(copy.capturedAt)) / DAY;
      const [closest] = pages.get(after.pageUrl)!.filter((copy) => age(copy) >= KEPT_MIN_DAYS && age(copy) <= KEPT_MAX_DAYS).sort((a, b) => Math.abs(age(a) - KEPT_DAYS) - Math.abs(age(b) - KEPT_DAYS));
      // A list that lost most of its names at once was more likely split up or misread than cut.
      return closest && after.vendors >= closest.vendors * (1 - MAX_LOSS) ? [closest] : [];
    });
    if (!before.length) continue;
    counted += 1;
    // Still listed on any of the company's pages counts: tools move between them.
    const listedNow = newest.flatMap((copy) => copy.tools);
    for (const tool of new Map(before.flatMap((copy) => copy.tools).map((tool) => [tool.id, tool])).values()) {
      const kept = current.has(`${companyId}:${tool.id}`) || listedNow.some((other) => other.category === tool.category && sameVendor(tool, other));
      const row = tools.get(tool.id) ?? { id: tool.id, listed: 0, kept: 0 };
      tools.set(tool.id, row);
      for (const count of [row, all]) { count.listed += 1; if (kept) count.kept += 1; }
    }
  }
  return { companies: counted, all, tools: [...tools.values()].filter((tool) => tool.listed >= KEPT_MIN_LISTED).sort((a, b) => b.listed - a.listed || a.id - b.id) };
}
