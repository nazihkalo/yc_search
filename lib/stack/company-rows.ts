import type { EvidenceKind } from "./evidence-kinds";

// Shared by the vendor page, its rows endpoint and the filter in the browser, so all
// three agree on what a row holds and what a filter matches. Keep it free of database imports.

/** Rows in the page itself, and in each later request. */
export const COMPANY_PAGE = 200;

type RowEvidence = { kind: EvidenceKind; url: string | null; text: string | null; seenAt: string };
export type CompanyRow = { id: number; name: string; slug: string | null; website: string | null; one_liner: string | null; tags: string[]; evidence: RowEvidence[] };
export type CompanyQuery = { text: string; sector: string; list: string };
export type CompanyRowsPage = { total: number; rows: CompanyRow[] };

/** One item per kind of source, strongest first; `evidence` is ordered by confidence. */
export function strongestPerKind<T extends { kind: EvidenceKind }>(evidence: T[]) {
  const seen = new Set<EvidenceKind>();
  return evidence.filter((item) => !seen.has(item.kind) && seen.add(item.kind));
}

/** Only what a row shows or is filtered by, so nothing else is sent to the browser. */
export function companyRows(companies: Omit<CompanyRow, "tags">[], tags: Map<number, string[]>): CompanyRow[] {
  return companies.map(({ id, name, slug, website, one_liner, evidence }) => ({
    id, name, slug, website, one_liner, tags: tags.get(id) ?? [],
    evidence: strongestPerKind(evidence).map(({ kind, url, text, seenAt }) => ({ kind, url, text, seenAt })),
  }));
}

export function filterCompanies(rows: CompanyRow[], { text, sector, list }: CompanyQuery) {
  const term = text.trim().toLowerCase();
  return rows.filter((row) => (!term || row.name.toLowerCase().includes(term)) && (!sector || row.tags.includes(sector)) && (!list || row.tags.includes(list)));
}

export function pageOf(rows: CompanyRow[], query: CompanyQuery, offset: number): CompanyRowsPage {
  const matches = filterCompanies(rows, query);
  return { total: matches.length, rows: matches.slice(offset, offset + COMPANY_PAGE) };
}
