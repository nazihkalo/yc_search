"use client";

import { useState } from "react";
import { Check } from "lucide-react";

import { askable } from "../../lib/explore-ask";
import { countBy, industryOfSub, KEY_LABEL, type ListKey, SIZES, STATUSES, valueLabel } from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { VendorLogo } from "../vendor-logo";
import { fmt, plural, quietClass, useExplore } from "./shared";

const SHORT = 5;
const LONG = 60;

/** The filters, each choice with how many companies it would leave. */
export function Facets() {
  const { state, selection, toggle } = useExplore();
  const [byCountry, setByCountry] = useState(false);
  const { filters } = state;
  const hiring = selection.pool("hiring").filter((company) => company.hiring).length;
  const remote = selection.pool("remote").filter((company) => company.remote > 0).length;
  const withTools = selection.pool("tool").filter((company) => company.hasToolList).length;
  return (
    <div>
      <div className="mb-5 grid grid-cols-[2fr_3fr] gap-2">
        <Toggle name="hiring" label="Hiring" count={hiring} on={filters.hiring} onClick={() => toggle("hiring")} />
        <Toggle name="remote" label="Remote friendly" count={remote} on={filters.remote} onClick={() => toggle("remote")} />
      </div>
      <FacetList name="industry" limit={8} />
      <FacetList
        // A search typed for cities means nothing for countries.
        key={byCountry ? "region" : "place"}
        name={byCountry ? "region" : "place"}
        title="Location"
        action={(
          <button type="button" onClick={() => setByCountry(!byCountry)} className={cn(quietClass, "no-underline hover:underline")}>
            {byCountry ? "By city" : "By country"}
          </button>
        )}
      />
      <FacetList name="size" limit={SIZES.length} />
      <FacetList name="status" limit={STATUSES.length} />
      <FacetList name="tool" note={`${plural(withTools, "company here publishes the tools it uses", "companies here publish the tools they use")}.`} />
      <FacetList name="tag" />
    </div>
  );
}

function Toggle({ name, label, count, on, onClick }: { name: "hiring" | "remote"; label: string; count: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      {...askable(name)}
      aria-pressed={on}
      onClick={onClick}
      className={cn("whitespace-nowrap rounded-lg border px-2.5 py-2 text-left text-sm font-semibold transition hover:border-primary", on ? "border-primary bg-primary/10" : "border-border")}
    >
      {label}
      <span className="block text-[13px] font-normal tabular-nums text-muted-foreground">{fmt(count)}<span className="sr-only"> companies</span></span>
    </button>
  );
}

function FacetList({ name, title = KEY_LABEL[name], note, action, limit = SHORT }: {
  name: ListKey; title?: string; note?: string; action?: React.ReactNode; limit?: number;
}) {
  const { data, state, selection, toggle } = useExplore();
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const chosen = state.filters[name];
  const counts = countBy(selection.pool(name), name);
  // Every size and outcome keeps its place; the rest come largest first.
  const fixed = name === "size" ? SIZES.length : name === "status" ? STATUSES.length : 0;
  for (let value = 0; value < fixed; value += 1) if (!counts.has(value)) counts.set(value, 0);
  for (const value of chosen) if (!counts.has(value)) counts.set(value, 0);
  const all = [...counts].sort((a, b) => (fixed ? a[0] - b[0] : b[1] - a[1] || a[0] - b[0]));
  const most = Math.max(1, ...counts.values());

  const wanted = open ? find.trim().toLowerCase() : "";
  const found = wanted ? all.filter(([value]) => valueLabel(data, name, value).toLowerCase().includes(wanted)) : all;
  const shown = found.slice(0, open ? LONG : limit);
  for (const entry of found) if (chosen.includes(entry[0]) && !shown.includes(entry)) shown.push(entry);

  return (
    <section className="mb-4 border-b border-border pb-3">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {note ? <p className="mb-1.5 text-[13px] leading-snug text-muted-foreground">{note}</p> : null}
      {open ? (
        <input
          type="search"
          value={find}
          onChange={(event) => setFind(event.target.value)}
          placeholder="Find…"
          aria-label={`Find in ${title.toLowerCase()}`}
          className="my-1.5 h-9 w-full rounded-md border border-border bg-background px-2.5 text-base sm:text-sm"
        />
      ) : null}
      {shown.map(([value, count]) => (
        <div key={value}>
          <Choice name={name} value={value} count={count} most={most} on={chosen.includes(value)} onClick={() => toggle(name, value)} />
          {name === "industry" && chosen.includes(value) ? <SubIndustries industry={value} /> : null}
        </div>
      ))}
      {all.length === 0 ? <p className="text-[13px] text-muted-foreground">None for these companies.</p> : null}
      {all.length > 0 && found.length === 0 ? <p className="text-[13px] text-muted-foreground">Nothing here by that name.</p> : null}
      {open && found.length > LONG ? <p className="py-1 text-[13px] text-muted-foreground">Type a name to find the other {fmt(found.length - LONG)}.</p> : null}
      {all.length > limit ? (
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setFind(""); }} className={cn(quietClass, "py-1.5")}>
          {open ? "Show fewer" : `All ${fmt(all.length)}`}
        </button>
      ) : null}
    </section>
  );
}

function SubIndustries({ industry }: { industry: number }) {
  const { data, state, selection, toggle } = useExplore();
  const subs = [...countBy(selection.pool("sub"), "sub")]
    .filter(([sub]) => industryOfSub(data, sub) === industry)
    .sort((a, b) => b[1] - a[1]);
  return subs.map(([sub, count]) => (
    <Choice key={sub} name="sub" value={sub} count={count} on={state.filters.sub.includes(sub)} onClick={() => toggle("sub", sub)} />
  ));
}

/** A name, a count and, in a top-level list, a bar against the largest count. */
function Choice({ name, value, count, most, on, onClick }: {
  name: ListKey; value: number; count: number; most?: number; on: boolean; onClick: () => void;
}) {
  const { data } = useExplore();
  return (
    <button
      type="button"
      {...askable(name, value)}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "group -mx-2 grid w-[calc(100%+1rem)] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-muted @4xl:py-1.5",
        most === undefined && "pl-6 text-[13px]",
        on && "font-semibold",
        count === 0 && !on && "opacity-50",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        {on ? <Check aria-hidden="true" strokeWidth={3} className="size-3.5 shrink-0 text-primary" /> : null}
        {name === "tool" ? <span aria-hidden="true"><VendorLogo name={data.tools[value].name} domain={data.tools[value].domain} size="xs" /></span> : null}
        <span className="truncate">{valueLabel(data, name, value)}</span>
      </span>
      <span className="text-[13px] font-normal tabular-nums text-muted-foreground">{fmt(count)}</span>
      {most !== undefined ? (
        <span aria-hidden="true" className="col-span-2 h-1 overflow-hidden rounded-r-sm bg-muted group-hover:bg-border">
          <span className={cn("block h-full rounded-r-sm", on ? "bg-primary" : "bg-foreground/35 group-hover:bg-primary")} style={{ width: `${(count / most) * 100}%` }} />
        </span>
      ) : null}
    </button>
  );
}
