"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { defaultNamed, foldSeries, type FoundingChart as Chart } from "../../../lib/stack/founding-years";

// Chart geometry in pixels. The width follows the container, so text stays at its CSS size on narrow screens.
const THIN = 5; // fewer companies than this and a bar is drawn faded
const H = 300, LEFT = 40, RIGHT = 8, TOP = 22, BOTTOM = 28;
const PLOT_H = H - TOP - BOTTOM;
/** "2010–12" and "2021" shorten to their first year where columns are narrow; the tooltip and table keep the full label. */
const shortLabel = (label: string) => label.replace(/^(≤?)\d{2}(\d{2}).*$/, "$1’$2");
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/**
 * Each bar is one founding-year group, split by the share of each vendor in the category.
 * `full` names every vendor the palette allows; the reader chooses how many of them stand apart from "Other".
 */
export function FoundingChart({ chart: full, hrefs, category }: { chart: Chart; hrefs: (string | null)[]; category: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null); // the series a legend entry points at
  const [adjusting, setAdjusting] = useState(false);
  const most = full.series.filter((series) => series.id !== null).length;
  const [named, setNamed] = useState(() => defaultNamed(full));
  const chart = foldSeries(full, named);
  const sliderId = useId();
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
  const step = PLOT_W / chart.groups.length;
  const barW = Math.min(40, step * 0.62);
  const slot = (index: number) => (chart.series[index].id === null ? "other" : String(index + 1));
  const shown = active === null ? null : chart.groups[active];

  return (
    <section className="founding" aria-labelledby="founding-title">
      <div className="founding-head">
        <h2 id="founding-title">By founding year</h2>
        <p>Each bar splits the {category} vendors used by companies founded in that period.</p>
      </div>
      <ul className="founding-legend">
        {chart.series.map((series, index) => (
          <li key={series.name} className={focus !== null && focus !== index ? "dim" : undefined}
            onPointerEnter={() => setFocus(index)} onPointerLeave={() => setFocus(null)} onFocus={() => setFocus(index)} onBlur={() => setFocus(null)}>
            <span className="swatch" data-slot={slot(index)} aria-hidden="true" />
            {series.id !== null && hrefs[index] ? <Link href={hrefs[index]!}>{series.name}</Link> : series.name}</li>
        ))}
        {most > 1 ? <li><button type="button" className="founding-adjust" aria-expanded={adjusting} aria-controls={sliderId} onClick={() => setAdjusting(!adjusting)}>Adjust</button></li> : null}
      </ul>
      {most > 1 ? (
        <label className="founding-slider" id={sliderId} hidden={!adjusting}>
          Vendors named
          <input type="range" min={1} max={most} step={1} value={Math.min(named, most)} onChange={(event) => { setNamed(Number(event.target.value)); setFocus(null); }} />
          <output>{Math.min(named, most)} of {most}</output>
        </label>
      ) : null}
      <div className="founding-plot" ref={plot} onPointerLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" data-focus={focus === null ? undefined : ""} aria-labelledby="founding-title" aria-describedby="founding-note">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = TOP + PLOT_H * (1 - tick / 100);
            return <g key={tick} className={tick ? "grid" : "axis"}><line x1={LEFT} x2={W - RIGHT} y1={y} y2={y} /><text x={LEFT - 8} y={y + 4} textAnchor="end">{tick}%</text></g>;
          })}
          {chart.groups.map((group, g) => {
            const x = LEFT + step * g + (step - barW) / 2;
            let y = TOP + PLOT_H;
            const top = group.counts.findLastIndex((count) => count > 0);
            return (
              <g key={group.label} className={["column", active !== null && active !== g ? "dim" : "", group.companies < THIN ? "thin" : ""].join(" ").trim()}>
                {group.counts.map((count, index) => {
                  if (!count) return null;
                  const h = (count / group.links) * PLOT_H;
                  y -= h;
                  // A 2px paper gap separates stacked segments; only the top segment is rounded.
                  const gap = index === top ? 0 : 2;
                  return index === top
                    ? <path key={index} data-slot={slot(index)} className={focus === index ? "on" : undefined} d={`M${x},${y + h}V${y + 3}q0,-3 3,-3h${barW - 6}q3,0 3,3V${y + h}Z`} />
                    : <rect key={index} data-slot={slot(index)} className={focus === index ? "on" : undefined} x={x} y={y + gap} width={barW} height={Math.max(0, h - gap)} />;
                })}
                {group.links ? <text className="n" x={x + barW / 2} y={TOP - 8} textAnchor="middle">{group.companies}</text> : null}
                <text className="label" x={x + barW / 2} y={H - 8} textAnchor="middle">{step >= 50 ? group.label : shortLabel(group.label)}</text>
                <rect className="hit" x={LEFT + step * g} y={0} width={step} height={H} onPointerEnter={() => setActive(g)} onPointerDown={() => setActive(g)} />
              </g>
            );
          })}
        </svg>
        {shown && active !== null ? (
          <div className="founding-tip" style={{ left: `${((LEFT + step * (active + 0.5)) / W) * 100}%` }} data-side={active > chart.groups.length / 2 ? "left" : "right"}>
            <strong>Founded {shown.label}</strong>
            <span className="sub">{shown.companies} companies{shown.batchDated ? `, ${pct(shown.batchDated, shown.companies)}% dated by YC batch` : ""}</span>
            <ul>
              {chart.series.map((series, index) => ({ series, index })).reverse().filter(({ index }) => shown.counts[index] > 0).map(({ series, index }) => (
                <li key={series.name}><span className="swatch" data-slot={slot(index)} aria-hidden="true" />{series.name}<span className="count">{pct(shown.counts[index], shown.links)}%</span></li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <p className="founding-note" id="founding-note">
        Numbers above the bars count companies; faded bars have fewer than {THIN}. Shares are of company–vendor links, so a company using two vendors counts once for each.
        {chart.batchDatedRecent >= 0.3 ? ` From 2019 on, ${pct(chart.batchDatedRecent, 1)}% of companies are dated by their YC batch, which can trail founding by a year or two.` : ""}
        {" "}Vendors that publish more customer stories are overrepresented. <Link href="/method">How this is collected</Link>
      </p>
      <details className="founding-table">
        <summary>Show as table</summary>
        <div className="scroll">
          <table className="ledger">
            <thead><tr><th>Founded</th><th>Companies</th>{chart.series.map((series) => <th key={series.name}>{series.name}</th>)}</tr></thead>
            <tbody>{chart.groups.map((group) => (
              <tr key={group.label}><th>{group.label}</th><td>{group.companies}</td>{group.counts.map((count, index) => <td key={index}>{group.links ? `${pct(count, group.links)}%` : "–"}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
