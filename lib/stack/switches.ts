import { squash } from "./search-intent";

// Tools that left a company's published vendor list as another of the same category joined it, read from archived copies.
// A list can only show that one name went and another came, so nothing here claims why. Kept free of the database so it can be tested.

export type ListedTool = { id: number; name: string; slug: string | null; domain: string | null; category: string };
/** One reliable copy of a page: every categorised tool on it, and how many vendors it named in all. */
export type ListCopy = { companyId: number; pageUrl: string; capturedAt: string; vendors: number; tools: ListedTool[] };
export type ListChange = { companyId: number; category: string; dropped: ListedTool[]; added: ListedTool[]; from: string; to: string; fromUrl: string; toUrl: string };

/** Copies further apart than this say too little about when a change happened. */
export const MAX_GAP_DAYS = 730;
/** A list that loses more of its vendors than this at once was more likely misread or split up than cut. */
export const MAX_LOSS = 0.4;

const DAY = 86_400_000;
export function archiveUrl(pageUrl: string, capturedAt: string) {
  return `https://web.archive.org/web/${new Date(capturedAt).toISOString().replace(/\D/g, "").slice(0, 14)}/${pageUrl}`;
}

/** "Google" and "Google Cloud", or two names at one domain, are one vendor written two ways. */
export function sameVendor(a: ListedTool, b: ListedTool) {
  if (a.id === b.id || (a.domain && a.domain === b.domain)) return true;
  const first = (name: string) => squash(name.trim().split(/[\s./-]+/)[0]);
  const [x, y] = [squash(a.name), squash(b.name)];
  return x.startsWith(y) || y.startsWith(x) || first(a.name) === first(b.name);
}

/**
 * Same-category changes between consecutive copies of a page, newest first. A tool counts as dropped only if no page of the
 * company lists it later and `current` (company:tool pairs with evidence today) does not hold it; as added only if no page listed it before,
 * and a later copy or today's evidence repeats it.
 */
export function findSwitches(copies: ListCopy[], current: Set<string>): ListChange[] {
  const first = new Map<string, number>(), last = new Map<string, number>();
  const key = (company: number, tool: number) => `${company}:${tool}`;
  for (const copy of copies) for (const tool of copy.tools) {
    const at = Date.parse(copy.capturedAt), pair = key(copy.companyId, tool.id);
    first.set(pair, Math.min(first.get(pair) ?? Infinity, at));
    last.set(pair, Math.max(last.get(pair) ?? -Infinity, at));
  }
  const pages = new Map<string, ListCopy[]>();
  for (const copy of copies) { const page = `${copy.companyId} ${copy.pageUrl}`; pages.set(page, [...(pages.get(page) ?? []), copy]); }

  const changes = new Map<string, ListChange>();
  for (const page of pages.values()) {
    page.sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
    for (let index = 1; index < page.length; index++) {
      const [before, after] = [page[index - 1], page[index]];
      const [from, to] = [Date.parse(before.capturedAt), Date.parse(after.capturedAt)];
      if (to - from > MAX_GAP_DAYS * DAY || after.vendors < before.vendors * (1 - MAX_LOSS)) continue;
      const kept = new Set(after.tools.map((tool) => tool.id)), had = new Set(before.tools.map((tool) => tool.id));
      const pair = (tool: ListedTool) => key(before.companyId, tool.id);
      const dropped = before.tools.filter((tool) => !kept.has(tool.id) && last.get(pair(tool))! <= from && !current.has(pair(tool)));
      const added = after.tools.filter((tool) => !had.has(tool.id) && first.get(pair(tool))! > from && (last.get(pair(tool))! > to || current.has(pair(tool))));
      for (const category of new Set(dropped.map((tool) => tool.category))) {
        // A renamed vendor is neither dropped nor added.
        const out = dropped.filter((tool) => tool.category === category && !after.tools.some((other) => sameVendor(tool, other)));
        const into = added.filter((tool) => tool.category === category && !before.tools.some((other) => sameVendor(tool, other)));
        if (!out.length || !into.length) continue;
        const id = [before.companyId, ...out.map((tool) => tool.id), "to", ...into.map((tool) => tool.id)].join(" ");
        if (!changes.has(id)) changes.set(id, { companyId: before.companyId, category, dropped: out, added: into, from: before.capturedAt, to: after.capturedAt, fromUrl: archiveUrl(before.pageUrl, before.capturedAt), toUrl: archiveUrl(after.pageUrl, after.capturedAt) });
      }
    }
  }
  return [...changes.values()].sort((a, b) => Date.parse(b.to) - Date.parse(a.to) || a.companyId - b.companyId);
}
