"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { HistoryYear } from "../../../lib/stack/queries";

// Chart geometry in pixels. The width follows the container, so text stays at its CSS size on narrow screens.
const H = 240, LEFT = 40, RIGHT = 8, TOP = 22, BOTTOM = 28;
const PLOT_H = H - TOP - BOTTOM;
const share = (row: HistoryYear) => (row.companies ? row.listing / row.companies : 0);
const pct = (value: number) => `${Math.round(value * 100)}%`;
/** The smallest round top for the axis that fits the largest share, with a tick step that lands on whole percents. */
const SCALES: [top: number, step: number][] = [[0.1, 0.05], [0.2, 0.05], [0.25, 0.05], [0.5, 0.1], [0.75, 0.25], [1, 0.25]];
const niceScale = (max: number) => SCALES.find(([top]) => max <= top) ?? SCALES[SCALES.length - 1];

/** Share of companies whose archived subprocessor list names the vendor at the end of each year. */
export function HistoryChart({ years, vendor }: { years: HistoryYear[]; vendor: string }) {
  const [active, setActive] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const PLOT_W = W - LEFT - RIGHT;
  const [top, tickStep] = niceScale(Math.max(...years.map(share)));
  const ticks = Array.from({ length: Math.round(top / tickStep) + 1 }, (_, i) => i * tickStep);
  const step = PLOT_W / years.length;
  const barW = Math.min(36, step * 0.62);
  const thisYear = new Date().getFullYear();
  const label = (year: number) => (year === thisYear ? `${year} so far` : String(year));
  // Narrow columns get two-digit years; the tooltip and table keep the full label.
  const axisLabel = (year: number) => (step >= 72 ? label(year) : step >= 40 ? `’${String(year).slice(2)}` : String(year).slice(2));
  const shown = active === null ? null : years[active];

  return (
    <section className="founding history" aria-labelledby="history-title">
      <div className="founding-head">
        <h2 id="history-title">On subprocessor lists over time</h2>
        <p>Share of companies whose archived subprocessor list names {vendor}, at the end of each year.</p>
      </div>
      <div className="founding-plot" ref={plot} onPointerLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="history-title" aria-describedby="history-note">
          {ticks.map((tick) => {
            const y = TOP + PLOT_H * (1 - tick / top);
            return <g key={tick} className={tick ? "grid" : "axis"}><line x1={LEFT} x2={W - RIGHT} y1={y} y2={y} /><text x={LEFT - 8} y={y + 4} textAnchor="end">{pct(tick)}</text></g>;
          })}
          {years.map((row, g) => {
            const x = LEFT + step * g + (step - barW) / 2;
            const h = (share(row) / top) * PLOT_H;
            const y = TOP + PLOT_H - h;
            return (
              <g key={row.year} className={["column", active !== null && active !== g ? "dim" : ""].join(" ").trim()}>
                {/* Rounded at the data end only, anchored to the baseline. */}
                {h > 0 ? <path data-slot="1" d={h > 3 ? `M${x},${y + h}V${y + 3}q0,-3 3,-3h${barW - 6}q3,0 3,3V${y + h}Z` : `M${x},${y + h}V${y}h${barW}V${y + h}Z`} /> : null}
                <text className="n" x={x + barW / 2} y={Math.min(y, TOP + PLOT_H) - 6} textAnchor="middle">{pct(share(row))}</text>
                <text className="label" x={x + barW / 2} y={H - 8} textAnchor="middle">{axisLabel(row.year)}</text>
                <rect className="hit" x={LEFT + step * g} y={0} width={step} height={H} onPointerEnter={() => setActive(g)} onPointerDown={() => setActive(g)} />
              </g>
            );
          })}
        </svg>
        {shown && active !== null ? (
          <div className="founding-tip" style={{ left: `${((LEFT + step * (active + 0.5)) / W) * 100}%` }} data-side={active > years.length / 2 ? "left" : "right"}>
            <strong>{label(shown.year)}</strong>
            <span className="sub">{shown.listing} of {shown.companies} companies name {vendor}</span>
            <ul><li><span className="swatch" data-slot="1" aria-hidden="true" />{vendor}<span className="count">{pct(share(shown))}</span></li></ul>
          </div>
        ) : null}
      </div>
      <p className="founding-note" id="history-note">
        From archived copies of company subprocessor pages in the Wayback Machine, read with the same extractor as today&rsquo;s pages.
        A list counts until the company&rsquo;s next archived copy; years with fewer than 10 known lists are left out.
        These are companies that publish subprocessor lists, so larger and more regulated companies are overrepresented. <Link href="/method">How this is collected</Link>
      </p>
      <details className="founding-table">
        <summary>Show as table</summary>
        <div className="scroll">
          <table className="ledger">
            <thead><tr><th>Year</th><th>Companies with a known list</th><th>Naming {vendor}</th><th>Share</th></tr></thead>
            <tbody>{years.map((row) => <tr key={row.year}><th>{label(row.year)}</th><td>{row.companies}</td><td>{row.listing}</td><td>{pct(share(row))}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
