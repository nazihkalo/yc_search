const RESULT_PARAMS = ["q", "tags", "industries", "batches", "regions", "stages", "years", "sources", "isHiring", "graph", "company"];

/** True when a dashboard link already carries a search, filter or company, so the results should be open on arrival. */
export function opensResults(params: Record<string, string | string[] | undefined>) {
  const tab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  return RESULT_PARAMS.some((key) => Boolean(params[key]?.length)) || tab === "analytics" || tab === "vendors";
}
