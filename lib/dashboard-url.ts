import type { ChatContext } from "./agent/context";

const RESULT_PARAMS = ["q", "tags", "industries", "batches", "regions", "stages", "years", "sources", "isHiring", "graph", "company"];

/** True when a dashboard link already carries a search, filter or company, so the results should be open on arrival. */
export function opensResults(params: Record<string, string | string[] | undefined>) {
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  return RESULT_PARAMS.some((key) => Boolean(params[key]?.length)) || tab === "analytics" || tab === "vendors";
}

export type BrowseFilters = {
  query: string;
  tags: string[];
  industries: string[];
  batches: string[];
  years: number[];
  regions: string[];
  stages: string[];
  isHiring: boolean;
  topCompany: boolean;
  nonprofit: boolean;
};

/** What the browse view shows, as context for the chat. Null when nothing narrows it. */
export function browseContext(companyId: number | null, filters: BrowseFilters, total?: number): ChatContext | null {
  if (companyId !== null) return Number.isInteger(companyId) && companyId > 0 ? { kind: "company", id: companyId } : null;
  const some = (values: Array<string | number>) => (values.length > 0 ? values.slice(0, 30).map(String) : undefined);
  const text = filters.query.trim().slice(0, 300);
  const parts = [
    text ? `“${text}”` : "",
    ...filters.batches,
    ...filters.industries,
    ...filters.tags,
    ...filters.years.map(String),
    ...filters.regions,
    ...filters.stages,
    filters.isHiring ? "Hiring" : "",
    filters.topCompany ? "Top companies" : "",
    filters.nonprofit ? "Nonprofit" : "",
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return {
    kind: "filters",
    label: `${parts.slice(0, 3).join(", ")}${parts.length > 3 ? ` +${parts.length - 3}` : ""}`.slice(0, 200),
    total,
    filters: {
      query: text || undefined,
      tags: some(filters.tags),
      industries: some(filters.industries),
      batches: some(filters.batches),
      regions: some(filters.regions),
      stages: some(filters.stages),
      launchYears: some(filters.years),
      isHiring: filters.isHiring || undefined,
      topCompany: filters.topCompany || undefined,
      nonprofit: filters.nonprofit || undefined,
    },
  };
}

/** The same, read from a dashboard link, so the first question has its context before the results load. */
export function linkContext(params: Record<string, string | string[] | undefined>): ChatContext | null {
  const one = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  const list = (key: string) => one(key).split(",").map((item) => item.trim()).filter(Boolean);
  const companyId = Number(one("company"));
  return browseContext(companyId || null, {
    query: one("q"),
    tags: list("tags"),
    industries: list("industries"),
    batches: list("batches"),
    years: list("years").map(Number).filter(Number.isFinite),
    regions: list("regions"),
    stages: list("stages"),
    isHiring: one("isHiring") === "1",
    topCompany: one("topCompany") === "1",
    nonprofit: one("nonprofit") === "1",
  });
}
