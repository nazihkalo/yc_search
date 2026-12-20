// Shares of a category's vendors among companies grouped by founding year, for the category page chart.

/** Years before 2019 are grouped so no bar rests on a handful of companies. */
export const YEAR_GROUPS = [
  { label: "≤2009", from: 0, to: 2009 }, { label: "2010–12", from: 2010, to: 2012 }, { label: "2013–15", from: 2013, to: 2015 },
  { label: "2016–18", from: 2016, to: 2018 }, { label: "2019–20", from: 2019, to: 2020 },
  ...[2021, 2022, 2023, 2024, 2025, 2026].map((year) => ({ label: String(year), from: year, to: year })),
];
/** Vendors the chart can name; the palette has this many colors that stay apart. The rest are always "Other". */
export const MAX_NAMED = 8;
/** Vendors named before the reader asks for more. */
export const DEFAULT_NAMED = 4;

export type YearRow = { vendor_id: number; name: string; year: number; batch_dated: boolean; companies: number };
export type FoundingSeries = { id: number | null; name: string };
export type FoundingGroup = { label: string; counts: number[]; links: number; companies: number; batchDated: number };
export type FoundingChart = { series: FoundingSeries[]; groups: FoundingGroup[]; links: number; batchDatedRecent: number };

const groupOf = (year: number) => YEAR_GROUPS.findIndex((group) => year >= group.from && year <= group.to);

/**
 * `ranked` is the category's vendors in the page's ranking order, so the chart's colors follow the list.
 * The top MAX_NAMED keep their own series; the rest fold into "Other". `foldSeries` narrows that for display.
 * `companyRows` gives each group's distinct companies and how many are dated by YC batch, not founding year.
 */
export function buildFoundingChart(ranked: { id: number; name: string }[], rows: YearRow[], companyRows: { year: number; batch_dated: boolean; companies: number }[]): FoundingChart | null {
  const kept = ranked.slice(0, MAX_NAMED);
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

/** How many vendors a chart names at first: all of them up to five, otherwise the top four beside "Other". */
export function defaultNamed(chart: FoundingChart) {
  const named = chart.series.filter((series) => series.id !== null).length;
  return named === chart.series.length && named <= DEFAULT_NAMED + 1 ? named : Math.min(named, DEFAULT_NAMED);
}

/** The same chart naming only its first `named` vendors, the rest added to "Other". Kept vendors keep their position, so their colors. */
export function foldSeries(chart: FoundingChart, named: number): FoundingChart {
  const keep = Math.max(1, Math.floor(named));
  if (keep >= chart.series.filter((series) => series.id !== null).length) return chart;
  const sum = (counts: number[]) => counts.slice(keep).reduce((total, count) => total + count, 0);
  return { ...chart, series: [...chart.series.slice(0, keep), { id: null, name: "Other" }], groups: chart.groups.map((group) => ({ ...group, counts: [...group.counts.slice(0, keep), sum(group.counts)] })) };
}
