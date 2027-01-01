"use client";

import { useState } from "react";

import { askable } from "../../lib/explore-ask";
import { compareGroups, type CompareSort, drillInto, KEY_LABEL, sortGroups, valueLabel } from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { VendorLogo } from "../vendor-logo";
import { fmt, percent, quietClass, useExplore } from "./shared";

const FIRST = 15;
const MOST = 80;

const points = (change: number) => {
  const value = Math.abs(change * 100);
  const text = value.toFixed(value < 0.995 ? 1 : 0);
  return Number(text) === 0 ? "0 pts" : `${change > 0 ? "+" : "−"}${text} pts`;
};

/** The matching companies split into groups, one row each. */
export function Compare() {
  const { data, state, selection, update } = useExplore();
  const [open, setOpen] = useState(false);
  const { by } = state;
  const comparison = compareGroups(data, selection.matches, by);
  const { base, years, before, now, allActive } = comparison;
  const sorted = sortGroups(comparison, by, state.order);
  const timed = state.filters.year.length > 0 || state.filters.batch.length > 0;
  const hasTrend = comparison.hasTrend && !timed;
  const hasShare = timed || by === "tool";
  const beforeLabel = `${before[0]}–${String(before[1]).slice(2)}`;
  const rows = sorted.rows.slice(0, open ? MOST : FIRST);

  const byYear = by === "year" && sorted.order === null;
  const head = (order: CompareSort, label: React.ReactNode) => (
    <th scope="col" aria-sort={sorted.order === order ? "descending" : undefined} className="px-1.5 py-2.5 @2xl:px-2 text-right align-bottom font-medium">
      <button
        type="button"
        onClick={() => update((current) => ({ ...current, order }))}
        className={cn("whitespace-nowrap text-right leading-snug hover:text-foreground", sorted.order === order && "font-semibold text-foreground")}
      >
        {label}{sorted.order === order ? " ↓" : ""}
      </button>
    </th>
  );

  if (rows.length === 0) {
    return (
      <p className="py-8 text-sm text-muted-foreground">
        {by === "tool" && selection.matches.length > 0 ? "None of these companies publishes the tools it uses." : "There are no groups to compare for these filters."}
      </p>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
          <thead className="text-[13px] text-muted-foreground">
            <tr>
              <th scope="col" aria-sort={byYear ? "descending" : undefined} className="sticky left-0 z-10 bg-background py-2.5 pr-2 text-left align-bottom font-medium">
                {by === "year" ? (
                  <button type="button" onClick={() => update((current) => ({ ...current, order: null }))} className={cn("whitespace-nowrap hover:text-foreground", byYear && "font-semibold text-foreground")}>
                    Year{byYear ? " ↓" : ""}
                  </button>
                ) : by === "tool" ? "Tool" : KEY_LABEL[by]}
              </th>
              {head("count", "Companies")}
              {hasTrend ? (
                <>
                  <th scope="col" className="hidden whitespace-nowrap px-1.5 py-2.5 @2xl:px-2 text-right align-bottom font-medium leading-snug @2xl:table-cell">Share of each year,<br />{years[0]} to {now}</th>
                  {head("before", beforeLabel)}
                  {head("now", String(now))}
                  {head("change", "Change")}
                </>
              ) : null}
              {hasShare ? <th scope="col" className="px-1.5 py-2.5 @2xl:px-2 text-right align-bottom font-medium">Share</th> : null}
              {allActive ? null : (
                <>
                  {head("active", "Active")}
                  {head("exited", <>Acquired<br />or public</>)}
                  <th scope="col" className="px-1.5 py-2.5 @2xl:px-2 text-right align-bottom font-medium">Outcome</th>
                </>
              )}
              {head("hiring", "Hiring")}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const name = valueLabel(data, by, row.value);
              const closed = Math.max(0, 1 - row.active - row.exited);
              const high = Math.max(...row.trend.map((value) => value ?? 0)) || 1;
              return (
                <tr key={row.value} {...askable(by, row.value)} className="group hover:bg-muted [&>*]:border-t [&>*]:border-border">
                  <th scope="row" className="sticky left-0 z-10 max-w-44 bg-background py-2 pr-2 text-left font-semibold group-hover:bg-muted sm:max-w-none">
                    <button
                      type="button"
                      onClick={() => {
                        update((current) => ({ ...current, view: "list", filters: drillInto(current.filters, by, row.value) }));
                      }}
                      className="flex items-center gap-2 text-left hover:text-primary"
                    >
                      {by === "tool" ? <span aria-hidden="true"><VendorLogo name={name} domain={data.tools[row.value].domain} size="xs" /></span> : null}
                      {by === "size" ? `${name} people` : name}
                    </button>
                  </th>
                  <td className="px-1.5 py-2 @2xl:px-2 text-right">{fmt(row.count)}</td>
                  {hasTrend ? (
                    <>
                      {/* A phone has room for the change itself before the chart of it. */}
                      <td className="hidden px-1.5 py-2 @2xl:px-2 @2xl:table-cell">
                        <span role="img" aria-label={`${percent(row.before)} in ${beforeLabel}, ${percent(row.now)} in ${now}`} className="ml-auto flex h-6 w-28 items-end gap-0.5">
                          {row.trend.map((value, index) => (
                            <span key={years[index]} data-tip={`${years[index]}: ${value === null ? "too few companies" : percent(value)}`} className="flex h-full flex-1 items-end">
                              <span className={cn("min-h-px w-full rounded-t-[1px]", years[index] === now ? "bg-primary" : "bg-foreground/30")} style={{ height: `${((value ?? 0) / high) * 100}%` }} />
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="px-1.5 py-2 @2xl:px-2 text-right">{percent(row.before)}</td>
                      <td className="px-1.5 py-2 @2xl:px-2 text-right">{percent(row.now)}</td>
                      <td className="whitespace-nowrap px-1.5 py-2 @2xl:px-2 text-right">{points(row.change)}</td>
                    </>
                  ) : null}
                  {hasShare ? <td className="px-1.5 py-2 @2xl:px-2 text-right">{percent(row.share)}</td> : null}
                  {allActive ? null : (
                    <>
                      <td className="px-1.5 py-2 @2xl:px-2 text-right">{percent(row.active)}</td>
                      <td className="px-1.5 py-2 @2xl:px-2 text-right">{percent(row.exited)}</td>
                      <td className="px-1.5 py-2 @2xl:px-2">
                        <span
                          role="img"
                          aria-label={`${percent(closed)} closed`}
                          data-tip={`Active: ${percent(row.active)}\nAcquired or public: ${percent(row.exited)}\nClosed: ${percent(closed)}`}
                          className="ml-auto flex h-2.5 w-28 gap-0.5"
                        >
                          {row.active > 0 ? <span className="rounded-[1px] bg-outcome-active" style={{ flex: `${row.active} 1 0` }} /> : null}
                          {row.exited > 0 ? <span className="rounded-[1px] bg-outcome-exited" style={{ flex: `${row.exited} 1 0` }} /> : null}
                          {closed > 0.0001 ? <span className="rounded-[1px] bg-outcome-closed" style={{ flex: `${closed} 1 0` }} /> : null}
                        </span>
                      </td>
                    </>
                  )}
                  <td className="px-1.5 py-2 @2xl:px-2 text-right">{percent(row.hiring)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sorted.rows.length > FIRST ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(quietClass, "mt-3")}>
          {open ? "Show fewer" : sorted.rows.length > MOST ? `Show ${MOST} of ${fmt(sorted.rows.length)}` : `Show all ${fmt(sorted.rows.length)}`}
        </button>
      ) : null}
      <p className="mt-3 max-w-[70ch] text-[13px] leading-relaxed text-muted-foreground">
        {by === "tool" ? `Shares are of the ${fmt(base)} companies here that publish the tools they use. ` : ""}
        {by === "tag" || by === "place" || by === "region" || by === "tool" ? "A company can be in more than one group. " : ""}
        Select a group to see its companies.
        {allActive || timed ? "" : " Newer batches have had less time to exit or close, so select the same years before you compare outcomes."}
      </p>
    </>
  );
}
