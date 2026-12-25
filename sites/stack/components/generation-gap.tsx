import Link from "next/link";

import type { GapRow } from "../../../lib/stack/explore";
import { vendorHref } from "../links";
import { Logo } from "./logo";

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/**
 * A dot plot: each tool's share among young companies and among old ones, on one axis shared by both lists.
 * Every dot carries its value and the row ends with the counts, so nothing depends on hovering or on color.
 */
export function GapList({ title, rows, max, young, old }: { title: string; rows: GapRow[]; max: number; young: number; old: number }) {
  const ticks = Array.from({ length: Math.round(max * 10) }, (_, i) => i / 10);
  const at = (share: number) => `${(share / max) * 100}%`;
  return (
    <div className="gap-list">
      <h3>{title}</h3>
      <div className="gap-axis" aria-hidden="true"><span /><div>{ticks.map((tick) => <span key={tick} style={{ left: at(tick) }}>{tick ? `${tick * 100}%` : "0"}</span>)}</div><span>Companies</span></div>
      <ol>
        {rows.map((row) => {
          const youngLow = row.youngShare < row.oldShare;
          const [low, high] = youngLow ? [row.youngShare, row.oldShare] : [row.oldShare, row.youngShare];
          return (
            <li key={row.id} title={`${row.young.toLocaleString("en-US")} of ${young.toLocaleString("en-US")} young companies, ${row.old.toLocaleString("en-US")} of ${old.toLocaleString("en-US")} older companies`}>
              <Link href={vendorHref(row)}><Logo domain={row.domain} tool={row.name} /><span className="name">{row.name}</span></Link>
              <div className="gap-track" style={{ backgroundSize: `${100 / (max * 10)}% 100%` }}>
                <span className="gap-link" style={{ left: at(low), width: at(high - low) }} />
                <span className={`gap-dot ${youngLow ? "young" : "old"}`} style={{ left: at(low) }}><b className="before"><span className="sr">{youngLow ? "Young" : "Older"} companies: </span>{percent(low)}</b></span>
                <span className={`gap-dot ${youngLow ? "old" : "young"}`} style={{ left: at(high) }}><b className="after"><span className="sr">{youngLow ? "Older" : "Young"} companies: </span>{percent(high)}</b></span>
              </div>
              <span className="gap-counts"><span className="sr">Companies, young then older: </span>{row.young.toLocaleString("en-US")} <i>/</i> {row.old.toLocaleString("en-US")}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
