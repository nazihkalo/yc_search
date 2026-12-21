"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import type { SearchHit } from "../../../lib/stack/queries";
import { companyHref, companyToken, hostOf, plural, vendorHref } from "../links";
import { track } from "./analytics";
import { Logo } from "./logo";

/** An inline search, used as the company picker on the compare page when `compareWith` holds the current selection. */
export function SearchBox({ compareWith }: { compareWith?: string[] }) {
  const router = useRouter();
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ term: string; hits: SearchHit[]; failed: boolean } | null>(null);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const picking = compareWith !== undefined;
  const term = text.trim();

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(term)}${picking ? "&type=company" : ""}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Search failed");
        const hits: SearchHit[] = await response.json();
        setResult({ term, hits, failed: false });
        setActive(0);
        if (!hits.length) track("search_no_results", { surface: picking ? "compare" : "inline", query_length: term.length });
      } catch { if (!controller.signal.aborted) { setResult({ term, hits: [], failed: true }); track("search_failed", { surface: picking ? "compare" : "inline" }); } }
    }, 140);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, picking]);

  const hits = (result?.hits ?? []).filter((hit) => !picking || hit.type === "company");
  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    track(picking ? "compare_company_added" : "search_result_opened", { surface: picking ? "compare" : "inline", kind: hit.type, position: hits.indexOf(hit), query_length: term.length, ...(picking ? { compare_count: compareWith.length + 1 } : {}) });
    setOpen(false); setText(""); setResult(null);
    if (picking) {
      const params = new URLSearchParams();
      for (const token of new Set([...compareWith, companyToken(hit)])) params.append("c", token);
      router.push(`/compare?${params}`);
    } else router.push(hit.type === "vendor" ? vendorHref(hit) : companyHref(hit));
  };
  const showing = open && Boolean(term) && result !== null;

  return (
    <div className="search" ref={root} onBlur={(event) => { if (!root.current?.contains(event.relatedTarget)) setOpen(false); }}>
      <input type="search" role="combobox" autoComplete="off" value={text}
        aria-label={picking ? "Add a company" : "Search companies and tools"} placeholder={picking ? "Add a company" : "Search companies and tools"}
        aria-expanded={showing} aria-controls={listId} aria-activedescendant={showing && hits.length ? `${listId}-${active}` : undefined}
        onFocus={() => setOpen(true)} onChange={(event) => { setText(event.target.value); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          else if (event.key === "Enter") { event.preventDefault(); if (showing) go(hits[active]); }
          else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && hits.length) {
            event.preventDefault(); setOpen(true);
            setActive((active + (event.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
          }
        }} />
      <ul id={listId} role="listbox" aria-label="Results" hidden={!showing}>
        {hits.map((hit, index) => (
          <li key={`${hit.type}${hit.id}`} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            onMouseMove={() => setActive(index)} onMouseDown={(event) => { event.preventDefault(); go(hit); }}>
            <Logo domain={hit.type === "vendor" ? hit.domain : hostOf(hit.domain)} />
            <span>{hit.name}</span>
            <small>{hit.type === "vendor" ? `used by ${hit.count.toLocaleString("en-US")}` : plural(hit.count, "tool")}</small>
          </li>
        ))}
        {showing && !hits.length ? <li className="none" role="option" aria-selected="false" aria-disabled="true">{result?.failed ? "Search is unavailable. Try again." : `No ${picking ? "companies" : "results"} with public evidence match “${result?.term}”`}</li> : null}
      </ul>
    </div>
  );
}
