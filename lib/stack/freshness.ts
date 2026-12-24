import type { EvidenceKind } from "./evidence-kinds";

// How far to trust one company and tool pair, from what kind of source names it and when that source was last read.
// Kept free of the database so pages and the browser share it.

export type Strength = "strong" | "good" | "light";
export const STRENGTH_LABEL: Record<Strength, string> = { strong: "Strong", good: "Good", light: "Light" };
export const STRENGTH_NOTE: Record<Strength, string> = {
  strong: "The company itself lists the tool as a subprocessor or writes about running it, or both the company and the vendor name each other",
  good: "The company’s privacy or security page names the tool, or the vendor published a customer story",
  light: "Only the vendor’s customer page names the company",
};

/** A source last read longer ago than this may no longer hold. */
export const STALE_MONTHS = 12;

export function strengthOf(evidence: { kind: EvidenceKind }[]): Strength {
  const has = (...kinds: EvidenceKind[]) => evidence.some((item) => kinds.includes(item.kind));
  if (has("subprocessor", "company_post") || (has("disclosed_vendor") && has("case_study", "logo"))) return "strong";
  return has("disclosed_vendor", "case_study") ? "good" : "light";
}

/** strengthOf in SQL, over the rows of one company and tool pair aliased `e`. A database test holds the two together. */
export const STRENGTH_SQL = `CASE
  WHEN BOOL_OR(e.kind IN ('subprocessor', 'company_post')) OR (BOOL_OR(e.kind = 'disclosed_vendor') AND BOOL_OR(e.kind IN ('case_study', 'logo'))) THEN 'strong'
  WHEN BOOL_OR(e.kind IN ('disclosed_vendor', 'case_study')) THEN 'good' ELSE 'light' END`;

const month = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
export const monthLabel = (date: string | Date) => month.format(new Date(date));

export function isStale(date: string | Date, now = new Date()) {
  const limit = new Date(now);
  limit.setUTCMonth(limit.getUTCMonth() - STALE_MONTHS);
  return new Date(date) < limit;
}
