"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { MAP_POPULAR, mapScale, placeTools, type MapTool } from "../../../lib/stack/tool-map";
import { vendorHref } from "../links";
import { Logo } from "./logo";

const NARROW = 620;
const COUNTS = [30, 100, 300, 1000, 3000];
const count = (n: number) => n.toLocaleString("en-US");
const share = (tool: MapTool) => tool.young / tool.dated;
const pct = (value: number) => `${Math.round(value * 100)}%`;

/**
 * Tools by how many companies list them (up) and how many of those are young (right).
 * `usual` is the young share over every company: the line between the two halves. `range` is shared by every category, so a tool never moves when the list is narrowed.
 */
export function ToolMap({ tools, usual, range, youngFrom, categories = [] }: { tools: MapTool[]; usual: number; range: { least: number; most: number }; youngFrom: number; categories?: { id: string; label: string }[] }) {
  const plot = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1100, height: 600 });
  const [picked, setPicked] = useState<string | null>(null);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.max(260, Math.round(entry.contentRect.width)), height: Math.round(entry.contentRect.height) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Every logo at once does not fit a phone, so it opens on one category there until the reader picks.
  const category = picked ?? (size.width < NARROW && categories.length ? categories[0].id : "");
  const shown = useMemo(() => (category ? tools.filter((tool) => tool.category === category) : tools), [tools, category]);
  const spots = useMemo(() => placeTools(shown, size, range), [shown, size, range]);
  const scale = mapScale(size, range), midX = scale.x(usual), midY = scale.y(MAP_POPULAR);
  const over = active === null ? -1 : shown.findIndex((tool) => tool.id === active);
  const tip = over < 0 ? null : shown[over];
  return (
    <div className="tool-map">
      {categories.length ? (
        <div className="quick" role="group" aria-label="Kind of tool">
          {[{ id: "", label: "All" }, ...categories].map((item) => <button key={item.id} type="button" aria-pressed={item.id === category} onClick={() => { setPicked(item.id); setActive(null); }}>{item.label}</button>)}
        </div>
      ) : null}
      <div className="map-plot" ref={plot}>
        {/* Clipped: the server draws it at desktop width, which would stretch a phone's page before it is measured. */}
        <div className="map-field">
        <div className="map-shade" style={{ left: midX, right: 0, top: 0, height: midY }} aria-hidden="true" />
        <div className="map-shade" style={{ left: 0, width: midX, top: midY, bottom: 0 }} aria-hidden="true" />
        <div aria-hidden="true">
          <b className="map-corner" style={{ left: 10, top: 8 }}>Established standard</b><b className="map-corner" style={{ right: 10, top: 8 }}>Startup default</b>
          <b className="map-corner" style={{ left: 10, bottom: 24 }}>Established niche</b><b className="map-corner" style={{ right: 10, bottom: 24 }}>Up and coming</b>
          {COUNTS.filter((n) => n >= range.least && n <= range.most).map((n) => <span key={n} className="map-tick" style={{ left: 6, top: scale.y(n) }}>{count(n)}</span>)}
          {[0.25, 0.5, 0.75].map((value) => <span key={value} className="map-tick at" style={{ left: scale.x(value), bottom: 4 }}>{pct(value)}</span>)}
        </div>
        <ul>
          {shown.map((tool, index) => (
            <li key={tool.id} style={{ left: spots[index].x, top: spots[index].y }}>
              <Link href={vendorHref(tool)} onPointerEnter={() => setActive(tool.id)} onPointerLeave={() => setActive(null)} onFocus={() => setActive(tool.id)} onBlur={() => setActive(null)}
                aria-label={`${tool.name}: listed by ${count(tool.companies)} companies, ${pct(share(tool))} of them founded in ${youngFrom} or later`}>
                <Logo domain={tool.domain} tool={tool.name} size={26} />{spots[index].name ? <span className="map-name" data-side={spots[index].name}>{tool.name}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
        </div>
        {tip ? (
          <div className="founding-tip" style={{ left: spots[over].x, top: Math.min(spots[over].y, size.height - 96) }} data-side={spots[over].x > size.width / 2 ? "left" : "right"}>
            <strong>{tip.name}</strong><span className="sub">Listed by {count(tip.companies)} companies</span>
            <span className="sub">{pct(share(tip))} founded in {youngFrom} or later ({count(tip.young)} of {count(tip.dated)} with a known year)</span>
          </div>
        ) : null}
      </div>
      <p className="map-axis" aria-hidden="true"><span>← Older companies</span><span>Share founded in {youngFrom} or later</span><span>Younger companies →</span></p>
      <details className="founding-table">
        <summary>Show as table</summary>
        <div className="scroll"><table className="ledger">
          <thead><tr><th>Tool</th><th>Companies listing it</th><th>With a known founding year</th><th>Founded in {youngFrom} or later</th></tr></thead>
          <tbody>{shown.map((tool) => <tr key={tool.id}><th>{tool.name}</th><td>{count(tool.companies)}</td><td>{count(tool.dated)}</td><td>{pct(share(tool))}</td></tr>)}</tbody>
        </table></div>
      </details>
    </div>
  );
}
