"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { Cohort } from "../../../lib/stack/queries";
import { withCohort } from "../links";

/** Narrows every count on the page to one group of companies: a list they are on, or what they do. */
export function Cohorts({ cohorts, current, path }: { cohorts: Cohort[]; current: string; path: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const selected = cohorts.find((cohort) => cohort.id === current);
  const term = text.trim().toLowerCase();

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  // A tool sector is reached from its category page, so it is only offered while selected.
  const section = (label: string, kinds: Cohort["kind"][]) => {
    const items = cohorts.filter((cohort) => kinds.includes(cohort.kind) && cohort.id !== "all" && (cohort.kind !== "tool" || cohort.id === current) && cohort.label.toLowerCase().includes(term));
    return items.length ? (
      <section>
        <h3>{label}</h3>
        <ul>
          {items.map((cohort) => (
            <li key={cohort.id}>
              <Link href={withCohort(path, cohort.id)} scroll={false} aria-current={cohort.id === current ? "true" : undefined} onClick={() => setOpen(false)}>
                <span>{cohort.label}</span><span className="count">{cohort.companies.toLocaleString("en-US")}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    ) : null;
  };
  const lists = section("Listed in", ["list"]);
  const sectors = section("Sector", ["sector", "tool"]);

  return (
    <div className="filter" ref={root} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="axis">Companies</span>
        <strong>{selected && current !== "all" ? selected.label : "All"}</strong>
        {selected ? <span className="count">{selected.companies.toLocaleString("en-US")}</span> : null}
        <span aria-hidden="true">▾</span>
      </button>
      {current !== "all" ? <Link className="clear" href={path} scroll={false}>Clear filter</Link> : null}
      {open ? (
        <div className="panel">
          <input type="search" autoFocus value={text} onChange={(event) => setText(event.target.value)} placeholder="Find a list or sector" aria-label="Find a list or sector" />
          {lists}{sectors}
          {!lists && !sectors ? <p className="none">No list or sector matches “{text.trim()}”</p> : null}
        </div>
      ) : null}
    </div>
  );
}
