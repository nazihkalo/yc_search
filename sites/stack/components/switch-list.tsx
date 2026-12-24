import Link from "next/link";

import { monthLabel } from "../../../lib/stack/freshness";
import { categoryById } from "../../../lib/stack/queries";
import type { ListedTool } from "../../../lib/stack/switches";
import type { Switch } from "../../../lib/stack/tool-queries";
import { companyHref, hostOf, vendorHref } from "../links";
import { Logo } from "./logo";

/** One row per change, with the two archived pages that show it. `focus` marks the tool the page is about. */
export function SwitchList({ rows, focus, hideCompany }: { rows: Switch[]; focus?: number; hideCompany?: boolean }) {
  const tools = (list: ListedTool[]) => <ul className="tool-list">{list.map((tool) => <li key={tool.id}><Link className={tool.id === focus ? "shared" : undefined} href={vendorHref(tool)}>{tool.name}</Link></li>)}</ul>;
  return (
    <div className="scroll" role="region" aria-label="Vendor list changes" tabIndex={0}>
      <table className="ledger switches">
        <thead><tr>{hideCompany ? null : <th scope="col">Company</th>}<th scope="col">Dropped</th><th scope="col">Added</th><th scope="col">Between</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={`${row.company.id} ${row.category} ${row.toUrl}`}>
            {hideCompany ? null : <th scope="row"><Link href={companyHref(row.company)}><Logo domain={hostOf(row.company.website)} />{row.company.name}</Link></th>}
            <td>{tools(row.dropped)}</td><td>{tools(row.added)}</td>
            <td><a href={row.fromUrl} target="_blank" rel="noopener noreferrer nofollow">{monthLabel(row.from)}</a> and <a href={row.toUrl} target="_blank" rel="noopener noreferrer nofollow">{monthLabel(row.to)}</a><br /><Link className="soft" href={`/switches?category=${row.category}`}>{categoryById(row.category)?.label}</Link></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
