"use client";

import { useState, type ReactNode } from "react";

import type { CompanyTag } from "../../../lib/stack/queries";

const PAGE = 200;

/** Narrows a long list of companies by name and by what the companies are. `rows` are the table rows, in the order of `meta`. */
export function CompanyFilter({ meta, rows, tags, noun }: { meta: { name: string; tags: string[] }[]; rows: ReactNode[]; tags: CompanyTag[]; noun: string }) {
  const [text, setText] = useState("");
  const [sector, setSector] = useState("");
  const [list, setList] = useState("");
  const [shown, setShown] = useState(PAGE);
  const term = text.trim().toLowerCase();
  const matches = meta.map((item, index) => ({ item, index }))
    .filter(({ item }) => (!term || item.name.toLowerCase().includes(term)) && (!sector || item.tags.includes(sector)) && (!list || item.tags.includes(list)));
  const filtered = Boolean(term || sector || list);
  const select = (label: string, kind: CompanyTag["kind"], value: string, set: (value: string) => void) => {
    const options = tags.filter((tag) => tag.kind === kind);
    return options.length ? (
      <label><span>{label}</span>
        <select value={value} onChange={(event) => { set(event.target.value); setShown(PAGE); }}>
          <option value="">Any</option>
          {options.map((tag) => <option key={tag.id} value={tag.id}>{tag.label} ({tag.companies.toLocaleString("en-US")})</option>)}
        </select>
      </label>
    ) : null;
  };
  const top = tags.filter((tag) => tag.kind === "sector").slice(0, 6);

  return (
    <>
      <div className="narrow">
        <input type="search" value={text} onChange={(event) => { setText(event.target.value); setShown(PAGE); }} placeholder={`Find a company using ${noun}`} aria-label={`Find a company using ${noun}`} />
        {select("Sector", "sector", sector, setSector)}
        {select("Listed in", "list", list, setList)}
        {top.length > 1 ? (
          <div className="quick" role="group" aria-label="Common sectors">
            {top.map((tag) => <button key={tag.id} type="button" aria-pressed={sector === tag.id} onClick={() => { setSector(sector === tag.id ? "" : tag.id); setShown(PAGE); }}>{tag.label} <span>{tag.companies.toLocaleString("en-US")}</span></button>)}
          </div>
        ) : null}
        <p role="status">
          {filtered ? `${matches.length.toLocaleString("en-US")} of ${meta.length.toLocaleString("en-US")} companies` : null}
          {filtered ? <button type="button" className="clear" onClick={() => { setText(""); setSector(""); setList(""); setShown(PAGE); }}>Clear filters</button> : null}
        </p>
      </div>
      {matches.length ? (
        <table className="ledger">
          <thead><tr><th scope="col">Company</th><th scope="col">What it does</th><th scope="col">Evidence</th></tr></thead>
          <tbody>{matches.slice(0, shown).map(({ index }) => rows[index])}</tbody>
        </table>
      ) : <p className="empty">No company using {noun} matches these filters.</p>}
      {matches.length > shown ? <button type="button" className="button more-rows" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, matches.length - shown)} more of {(matches.length - shown).toLocaleString("en-US")}</button> : null}
    </>
  );
}
