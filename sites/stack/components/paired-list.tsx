import Link from "next/link";

import type { PairRow } from "../../../lib/stack/pairing";
import { vendorHref } from "../links";
import { Logo } from "./logo";

// One decimal below ten, none from ten up; the cut is on the rounded figure so 9.96 reads "10", not "10.0".
const short = (value: number) => (value < 9.95 ? value.toFixed(1) : String(Math.round(value)));
const percent = (share: number) => `${short(share * 100)}%`;
const times = (lift: number) => `${short(lift)}×`;

/**
 * A dot plot: each tool's share among this vendor's customers beside its share among all companies.
 * Every dot carries its value and the row ends with the multiple, so nothing depends on hovering or on color.
 */
export function PairedList({ vendor, rows, customers, companies, max, step }: { vendor: string; rows: PairRow[]; customers: number; companies: number; max: number; step: number }) {
  const ticks = Array.from({ length: Math.round(max / step) }, (_, i) => i * step);
  const at = (share: number) => `${(share / max) * 100}%`;
  const count = (n: number) => n.toLocaleString("en-US");
  return (
    <div className="gap-list pair-list">
      <p className="gap-key"><span><i className="here" />{vendor} customers</span><span><i className="all" />All companies</span></p>
      <div className="gap-axis" aria-hidden="true"><span /><div>{ticks.map((tick) => <span key={tick} style={{ left: at(tick) }}>{tick ? `${Math.round(tick * 100)}%` : "0"}</span>)}</div><span>vs. all</span></div>
      <ol>
        {rows.map((row) => (
          <li key={row.id} title={`${count(row.shared)} of ${count(customers)} ${vendor} customers, ${count(row.total)} of ${count(companies)} companies overall`}>
            <Link href={vendorHref(row)}><Logo domain={row.domain} tool={row.name} /><span className="name">{row.name}</span></Link>
            <div className="gap-track" style={{ backgroundSize: `${(step / max) * 100}% 100%` }}>
              <span className="gap-link" style={{ left: at(row.baseline), width: at(row.share - row.baseline) }} />
              <span className="gap-dot all" style={{ left: at(row.baseline) }}><b className="before"><span className="sr">All companies: </span>{percent(row.baseline)}</b></span>
              <span className="gap-dot here" style={{ left: at(row.share) }}><b className="after"><span className="sr">{vendor} customers: </span>{percent(row.share)}</b></span>
            </div>
            <span className="gap-counts"><b>{times(row.lift)}</b><span className="sr"> as common among {vendor} customers</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}
