// Shares of a category's vendors among companies grouped by founding year, for the category page chart.

/** Years before 2019 are grouped so no bar rests on a handful of companies. */
export const YEAR_GROUPS = [
  { label: "≤2009", from: 0, to: 2009 }, { label: "2010–12", from: 2010, to: 2012 }, { label: "2013–15", from: 2013, to: 2015 },
  { label: "2016–18", from: 2016, to: 2018 }, { label: "2019–20", from: 2019, to: 2020 },
  ...[2021, 2022, 2023, 2024, 2025, 2026].map((year) => ({ label: String(year), from: year, to: year })),
];
export const MAX_SERIES = 5;

export type YearRow = { vendor_id: number; name: string; year: number; batch_dated: boolean; companies: number };
export type FoundingSeries = { id: number | null; name: string };
export type FoundingGroup = { label: string; counts: number[]; links: number; companies: number; batchDated: number };
export type FoundingChart = { series: FoundingSeries[]; groups: FoundingGroup[]; links: number; batchDatedRecent: number };

const groupOf = (year: number) => YEAR_GROUPS.findIndex((group) => year >= group.from && year <= group.to);

/**
 * `ranked` is the category's vendors in the page's ranking order, so the chart's colors follow the list.
 * The top MAX_SERIES - 1 keep their own series when more exist; the rest fold into "Other".
 * `companyRows` gives each group's distinct companies and how many are dated by YC batch, not founding year.
 */
export function buildFoundingChart(ranked: { id: number; name: string }[], rows: YearRow[], companyRows: { year: number; batch_dated: boolean; companies: number }[]): FoundingChart | null {
  const kept = ranked.length > MAX_SERIES ? ranked.slice(0, MAX_SERIES - 1) : ranked.slice(0, MAX_SERIES);
  const series: FoundingSeries[] = kept.map(({ id, name }) => ({ id, name }));
  if (ranked.length > kept.length) series.push({ id: null, name: "Other" });
  const slot = new Map(kept.map(({ id }, index) => [id, index]));
  const groups: FoundingGroup[] = YEAR_GROUPS.map(({ label }) => ({ label, counts: series.map(() => 0), links: 0, companies: 0, batchDated: 0 }));
  for (const row of rows) {
    const group = groups[groupOf(row.year)];
    const index = slot.get(row.vendor_id) ?? (series.at(-1)?.id === null ? series.length - 1 : -1);
    if (!group || index < 0) continue;
    group.counts[index] += row.companies;
    group.links += row.companies;
  }
  for (const row of companyRows) {
    const group = groups[groupOf(row.year)];
    if (!group) continue;
    group.companies += row.companies;
    if (row.batch_dated) group.batchDated += row.companies;
  }
  const links = groups.reduce((total, group) => total + group.links, 0);
  if (links < 30 || groups.filter((group) => group.links > 0).length < 3) return null;
  const recent = groups.slice(4);
  const recentCompanies = recent.reduce((total, group) => total + group.companies, 0);
  return { series, groups, links, batchDatedRecent: recentCompanies ? recent.reduce((total, group) => total + group.batchDated, 0) / recentCompanies : 0 };
}
