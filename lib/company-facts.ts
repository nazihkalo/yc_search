// How a profile words facts that come from several places, best source first.

export type FundingRound = { stage: string; amount_usd: number | null; announced: string | null; lead_investors: string[]; source_url: string };

type FoundedFields = { founded_year: number | null; founded_year_estimate: number | null; founded_year_estimate_source: string | null; site_founded_year: number | null };

/** The sourced year, else one from Wikidata or the company's own site. A year guessed from the age of its domain is marked approximate. */
export function companyFounded(row: FoundedFields): { year: number; approximate: boolean } | null {
  if (row.founded_year) return { year: row.founded_year, approximate: false };
  const guessed = row.founded_year_estimate_source === "domain_age";
  if (row.founded_year_estimate && !guessed) return { year: row.founded_year_estimate, approximate: false };
  if (row.site_founded_year) return { year: row.site_founded_year, approximate: false };
  return row.founded_year_estimate ? { year: row.founded_year_estimate, approximate: true } : null;
}
export const foundedLabel = (founded: { year: number; approximate: boolean }) => `${founded.approximate ? "Around " : ""}${founded.year}`;

export function formatUsd(amount: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(amount);
}

/** Funding as a source stated it, else what the company's own site says, worded so the reader knows who is speaking. */
export function companyFunding(row: { funding: string | null; site_funding_total_usd: number | null }): string | null {
  return row.funding || (row.site_funding_total_usd ? `${formatUsd(row.site_funding_total_usd)} raised, per its website` : null);
}

export function stageLabel(stage: string) {
  if (!stage || stage === "unknown") return "Funding round";
  return stage.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}
/** "2024-03" as "Mar 2024"; anything not written as a year or a month is left out. */
export function announcedLabel(announced: string | null) {
  const [, year, month] = /^(\d{4})(?:-(0[1-9]|1[0-2]))?(?:-\d{2})?$/.exec(announced ?? "") ?? [];
  if (!year) return null;
  return month ? new Date(Date.UTC(Number(year), Number(month) - 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : year;
}
