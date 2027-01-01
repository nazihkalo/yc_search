"use client";

import { askable } from "../../lib/explore-ask";
import { countBy, yearBars } from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { fmt, percent, pillClass, useExplore } from "./shared";

const PARTS = [
  { key: "closed", label: "Closed", fill: "bg-outcome-closed" },
  { key: "exited", label: "Acquired or public", fill: "bg-outcome-exited" },
  { key: "active", label: "Active", fill: "bg-outcome-active" },
] as const;

/** Companies by batch year and how they turned out. Selecting a year filters by it. */
export function Years() {
  const { data, state, selection, toggle } = useExplore();
  const chosen = state.filters.year;
  const pool = selection.pool("year");
  const bars = yearBars(data, pool);
  const most = Math.max(1, ...bars.map((bar) => bar.total));
  const peak = bars.find((bar) => bar.total === most)?.year;
  const inBatch = countBy(pool, "batch");
  const batches = data.batches.flatMap((batch, index) => (chosen.some((year) => batch.includes(String(year))) ? [index] : []));

  return (
    <section aria-labelledby="explore-years" className="rounded-xl border border-border bg-card px-3 pb-3 pt-3.5 sm:px-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="explore-years" className="text-[15px] font-semibold">Companies by batch year</h2>
        <ul className="flex flex-wrap gap-x-3.5 text-[13px] text-muted-foreground">
          {[...PARTS].reverse().map((part) => (
            <li key={part.key} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2.5 rounded-[2px]", part.fill)} />
              {part.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex h-36 items-stretch gap-px sm:h-40">
        {bars.map((bar, index) => {
          const on = chosen.includes(bar.year);
          const lines = PARTS.toReversed().map((part) => `${part.label}: ${fmt(bar[part.key])}${bar.total > 0 ? ` (${percent(bar[part.key] / bar.total)})` : ""}`);
          return (
            <button
              key={bar.year}
              type="button"
              {...askable("year", bar.year)}
              aria-pressed={on}
              aria-label={`${bar.year}: ${bar.total} companies. ${lines.join(", ")}`}
              data-tip={[`${bar.year}: ${fmt(bar.total)} companies`, ...lines].join("\n")}
              onClick={() => toggle("year", bar.year)}
              className={cn("group flex min-w-0 flex-1 flex-col items-center rounded-t-md hover:bg-muted", on && "bg-muted")}
            >
              <span className={cn("flex min-h-0 w-full flex-1 flex-col items-center justify-end", chosen.length > 0 && !on && "opacity-30 group-hover:opacity-70")}>
                {bar.year === peak || on ? <span className="mb-0.5 hidden text-[13px] leading-none tabular-nums @4xl:block">{fmt(bar.total)}</span> : null}
                <span className="flex w-[76%] max-w-6 flex-col gap-px overflow-hidden rounded-t-[4px]" style={{ height: `${(bar.total / most) * 86}%` }}>
                  {PARTS.map((part) => (bar[part.key] > 0 ? <span key={part.key} className={cn("min-h-px", part.fill)} style={{ flex: `${bar[part.key]} 1 0` }} /> : null))}
                </span>
              </span>
              <span className={cn("h-5 whitespace-nowrap pt-1 text-xs leading-none tabular-nums text-muted-foreground", on && "font-semibold text-foreground")}>
                {/* Every fifth year on a narrow screen, every second on a wide one. */}
                <span className={cn("hidden", index % 2 === 0 && "@4xl:inline")}>{`’${String(bar.year).slice(2)}`}</span>
                <span className={cn("@4xl:hidden", index % 5 !== 0 && "hidden")}>{`’${String(bar.year).slice(2)}`}</span>
              </span>
            </button>
          );
        })}
      </div>
      {chosen.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          Narrow to a batch
          {batches.map((batch) => {
            const on = state.filters.batch.includes(batch);
            return (
              <button key={batch} type="button" {...askable("batch", batch)} aria-pressed={on} onClick={() => toggle("batch", batch)} className={cn(pillClass, "text-foreground", on && "border-primary bg-primary/10 font-semibold")}>
                {data.batches[batch]} <span className="font-normal text-muted-foreground">{fmt(inBatch.get(batch) ?? 0)}</span>
              </button>
            );
          })}
        </div>
      ) : <p className="mt-1.5 text-[13px] text-muted-foreground">Select a year to filter by it, or several to combine them.</p>}
    </section>
  );
}
