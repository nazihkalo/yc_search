"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { COMPANY_PAGE, filterCompanies, type CompanyQuery, type CompanyRow, type CompanyRowsPage } from "../../../lib/stack/company-rows";
import type { CompanyTag } from "../../../lib/stack/queries";
import { companyHref, findHref, hostOf } from "../links";
import { EvidenceLinks } from "./evidence";
import { Logo } from "./logo";

/** Rows on screen before the rest of the first page unfolds, so what follows the list stays in reach. */
const FOLD = 15;

async function fetchPage(vendorId: number, query: CompanyQuery, offset: number, signal?: AbortSignal): Promise<CompanyRowsPage> {
  const params = new URLSearchParams();
  if (query.text) params.set("q", query.text);
  if (query.sector) params.set("sector", query.sector);
  if (query.list) params.set("list", query.list);
  if (offset) params.set("offset", String(offset));
  const response = await fetch(`/api/vendor/${vendorId}/companies?${params}`, { signal });
  if (!response.ok) throw new Error("Company list failed");
  return response.json();
}

/**
 * Narrows a long list of companies by name and by what the companies are. `initial` holds the first rows of `total`.
 * A list that fits in the page is filtered here; for a longer one, matches and further rows are asked for when needed.
 */
export function CompanyFilter({ vendor, initial, total, tags, start }: { vendor: { id: number; name: string; slug: string | null }; initial: CompanyRow[]; total: number; tags: CompanyTag[]; start: CompanyQuery }) {
  const { id: vendorId, name: noun } = vendor;
  const [text, setText] = useState(start.text);
  const [sector, setSector] = useState(start.sector);
  const [list, setList] = useState(start.list);
  const [loaded, setLoaded] = useState<CompanyRowsPage & { key: string }>({ key: "", total, rows: initial });
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [unfolded, setUnfolded] = useState(false);

  const complete = initial.length >= total;
  const term = text.trim().toLowerCase();
  const filtered = Boolean(term || sector || list);
  const key = filtered ? JSON.stringify([term, sector, list]) : "";
  const local = complete ? filterCompanies(initial, { text: term, sector, list }) : null;
  const ready = loaded.key === key;
  // Until the matches arrive, the rows already on screen stay. Without a filter the first rows are always at hand.
  const view: CompanyRowsPage = local ? { total: local.length, rows: local } : ready || filtered ? loaded : { total, rows: initial };
  const waiting = !complete && filtered && !ready;
  const error = failed === key;

  useEffect(() => {
    if (!waiting) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const page = await fetchPage(vendorId, { text: term, sector, list }, 0, controller.signal);
        if (controller.signal.aborted) return;
        setLoaded({ key, ...page });
        setFailed(null);
      } catch { if (!controller.signal.aborted) setFailed(key); }
    }, 140);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [waiting, vendorId, key, term, sector, list, attempt]);

  // The filter stays in the address, so a reload or a shared link shows the same companies.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const [name, value] of [["q", text.trim()], ["sector", sector], ["list", list]]) { if (value) params.set(name, value); else params.delete(name); }
    const next = `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", next);
  }, [text, sector, list]);
  const group = new URLSearchParams([["sector", sector], ["list", list]].filter(([, value]) => value));

  const showMore = async () => {
    setLoadingMore(true);
    setFailed(null);
    try {
      const page = await fetchPage(vendorId, { text: term, sector, list }, view.rows.length);
      setLoaded((current) => {
        // The filter changed while these rows were on their way.
        if (current.key !== key && filtered) return current;
        const before = current.key === key ? current.rows : initial;
        const known = new Set(before.map((row) => row.id));
        return { key, total: page.total, rows: [...before, ...page.rows.filter((row) => !known.has(row.id))] };
      });
    } catch { setFailed(key); }
    setLoadingMore(false);
  };

  const clear = () => { setText(""); setSector(""); setList(""); };
  const select = (label: string, kind: CompanyTag["kind"], value: string, set: (value: string) => void) => {
    const options = tags.filter((tag) => tag.kind === kind);
    return options.length ? (
      <label><span>{label}</span>
        <select value={value} onChange={(event) => set(event.target.value)}>
          <option value="">Any</option>
          {options.map((tag) => <option key={tag.id} value={tag.id}>{tag.label} ({tag.companies.toLocaleString("en-US")})</option>)}
        </select>
      </label>
    ) : null;
  };
  const top = tags.filter((tag) => tag.kind === "sector").slice(0, 6);
  const labels = new Map(tags.map((tag) => [tag.id, tag.label]));
  const left = view.total - view.rows.length;
  const folded = !unfolded && !filtered && view.rows.length > FOLD + 3;

  return (
    <>
      <div className="narrow">
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder={`Find a company using ${noun}`} aria-label={`Find a company using ${noun}`} />
        {select("Sector", "sector", sector, setSector)}
        {select("Listed in", "list", list, setList)}
        {top.length > 1 ? (
          <div className="quick" role="group" aria-label="Common sectors">
            {top.map((tag) => <button key={tag.id} type="button" aria-pressed={sector === tag.id} onClick={() => setSector(sector === tag.id ? "" : tag.id)}>{tag.label} <span>{tag.companies.toLocaleString("en-US")}</span></button>)}
          </div>
        ) : null}
        <p className="combine"><Link href={findHref([vendor], [], group)}>Combine with other tools, or download as CSV</Link></p>
        <p role="status">
          {error ? "The list could not be loaded." : waiting ? "Searching…" : filtered ? `${view.total.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} companies` : null}
          {error && waiting ? <button type="button" className="clear" onClick={() => { setFailed(null); setAttempt(attempt + 1); }}>Try again</button> : null}
          {filtered ? <button type="button" className="clear" onClick={clear}>Clear filters</button> : null}
        </p>
      </div>
      {view.rows.length ? (
        <table className="ledger" aria-busy={waiting && !error}>
          <thead><tr><th scope="col">Company</th><th scope="col">What it does</th><th scope="col">Evidence</th></tr></thead>
          <tbody>
            {view.rows.map((company, index) => (
              <tr key={company.id} hidden={folded && index >= FOLD}>
                <th scope="row"><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} />{company.name}</Link></th>
                <td>{company.one_liner}
                  <span className="tags">{company.tags.filter((tag) => tag.startsWith("sector:")).slice(0, 3).map((tag) => <span key={tag}>{labels.get(tag)}</span>)}</span></td>
                <td><EvidenceLinks evidence={company.evidence} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : waiting ? null : <p className="empty">No company using {noun} matches these filters.</p>}
      {folded ? <button type="button" className="button more-rows" onClick={() => setUnfolded(true)}>{left ? `Show ${view.rows.length - FOLD} more of ${(view.total - FOLD).toLocaleString("en-US")}` : `Show all ${view.total}`}</button> : left > 0 && !waiting ? <button type="button" className="button more-rows" disabled={loadingMore} onClick={showMore}>{loadingMore ? "Loading…" : `Show ${Math.min(COMPANY_PAGE, left)} more of ${left.toLocaleString("en-US")}`}</button> : null}
    </>
  );
}
