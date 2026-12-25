"use client";

import { Check, Minus, Plus, SlidersHorizontal, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useRef, useState, type ReactNode } from "react";

import { vendorToken } from "../links";
import { track } from "./analytics";
import { JobIcon } from "./icons";
import { Logo } from "./logo";
import { SearchBox } from "./search-box";

export type Pick = { id: number; name: string; slug: string | null; domain: string | null; without?: boolean };
export type BoardJob = { category: string; label: string; tools: Pick[] };

/**
 * Tools chosen by tapping logos. The choice lives in the address, so every tap refreshes the results beside it and the page can be shared.
 * On the finder a chosen tool can be flipped to "not using".
 */
export function ToolBoard({ jobs, picked, max, page, extra = "", children }: { jobs: BoardJob[]; picked: Pick[]; max: number; page: "/my-stack" | "/find"; /** The rest of the address, kept as is. */ extra?: string; children?: ReactNode }) {
  const router = useRouter();
  const [picks, setPicks] = useOptimistic(picked);
  // A finder link opens on its results, with the board folded; someone picking keeps the board open.
  const [open, setOpen] = useState(page === "/my-stack" || !picked.length);
  // Two quick taps can both land before the page redraws, so each builds on the last choice rather than on what was drawn.
  const latest = useRef(picks);
  useEffect(() => { latest.current = picks; }, [picks]);
  const full = picks.length >= max;
  const go = (next: Pick[]) => startTransition(() => {
    latest.current = next;
    setPicks(next);
    const params = new URLSearchParams(next.map((tool) => [page === "/find" ? (tool.without ? "without" : "with") : "t", vendorToken(tool)]));
    for (const [key, value] of new URLSearchParams(extra)) params.append(key, value);
    router.replace(params.size ? `${page}?${params}` : page, { scroll: false });
  });
  const has = (id: number) => picks.some((tool) => tool.id === id);
  const toggle = (tool: Pick, via: string) => {
    const now = latest.current;
    if (now.some((item) => item.id === tool.id)) return go(now.filter((item) => item.id !== tool.id));
    if (now.length >= max) return;
    track("tool_picked", { page: page.slice(1), via, count: now.length + 1 });
    go([...now, { id: tool.id, name: tool.name, slug: tool.slug, domain: tool.domain }]);
  };
  return (
    <>
      {picks.length ? (
        <div className="tray" role="group" aria-label="Picked tools">
          <ul>{picks.map((tool) => (
            <li key={tool.id} className={tool.without ? "without" : undefined}>
              {page === "/find" ? <button type="button" className="flip" aria-pressed={!tool.without} onClick={() => go(latest.current.map((item) => item.id === tool.id ? { ...item, without: !item.without } : item))} title="Switch between using and not using">
                {tool.without ? <Minus size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}{tool.without ? "not using" : "using"}</button> : null}
              <Logo domain={tool.domain} tool={tool.name} /><span>{tool.name}</span>
              <button type="button" onClick={() => toggle(tool, "tray")} aria-label={`Remove ${tool.name}`}><X size={15} aria-hidden="true" /></button>
            </li>
          ))}</ul>
          <button type="button" className="clear" onClick={() => go([])}>Clear</button>
          <a className="to-results" href="#results">See results</a>
        </div>
      ) : null}
      {page === "/find" && picks.length ? <button type="button" className="refine" aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal size={16} aria-hidden="true" />{open ? "Hide tools" : "Add or change tools"}</button> : null}
      {open || !picks.length ? <><div className="tap-board">
        {jobs.map((job) => (
          <section key={job.category} role="group" aria-label={job.label}>
            <h2 className="job"><JobIcon category={job.category} />{job.label}</h2>
            <div>{job.tools.map((tool) => (
              <button key={tool.id} type="button" aria-pressed={has(tool.id)} disabled={full && !has(tool.id)} onClick={() => toggle(tool, "board")}>
                <Logo domain={tool.domain} tool={tool.name} size={24} /><span>{tool.name}</span>{has(tool.id) ? <Check size={15} strokeWidth={2.5} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
              </button>
            ))}</div>
          </section>
        ))}
      </div>
      <div className="missing">{full ? <p className="hint">That’s the most you can pick, {max}.</p> : <SearchBox label="Something else? Type its name" onTool={(tool) => { if (!has(tool.id)) toggle(tool, "search"); }} />}{children}</div></> : null}
    </>
  );
}
