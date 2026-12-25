import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { monthLabel } from "../../../lib/stack/freshness";
import { categoryById } from "../../../lib/stack/queries";
import { slotFor } from "../../../lib/stack/slots";
import type { ListedTool } from "../../../lib/stack/switches";
import type { Switch } from "../../../lib/stack/tool-queries";
import { companyHref, hostOf, vendorHref } from "../links";
import { JobIcon } from "./icons";
import { Logo } from "./logo";

/** One card per change: what left the list, what joined it, and the two archived pages that show it. `focus` marks the tool the page is about. */
export function SwitchList({ rows, focus, hideCompany }: { rows: Switch[]; focus?: number; hideCompany?: boolean }) {
  const tools = (list: ListedTool[], side: string) => (
    <span className={side}><span className="sr">{side === "from" ? "Dropped " : "Added "}</span>{list.map((tool) => <Link key={tool.id} className={tool.id === focus ? "focus" : undefined} href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={32} /><span className="name">{tool.name}</span></Link>)}</span>
  );
  return (
    <ul className="switch-list">{rows.map((row) => (
      <li key={`${row.company.id} ${row.category} ${row.toUrl}`}>
        <p className="who">{hideCompany ? null : <Link href={companyHref(row.company)}><Logo domain={hostOf(row.company.website)} size={20} />{row.company.name}</Link>}
          <Link className="job" href={`/switches?category=${row.category}`}><JobIcon category={row.category} size={15} />{slotFor(row.category)?.label ?? categoryById(row.category)?.label}</Link></p>
        <div className="move">{tools(row.dropped, "from")}<ArrowRight size={20} strokeWidth={1.75} aria-hidden="true" />{tools(row.added, "to")}</div>
        <p className="when">Listed <a href={row.fromUrl} target="_blank" rel="noopener noreferrer nofollow">{monthLabel(row.from)}</a>, changed by <a href={row.toUrl} target="_blank" rel="noopener noreferrer nofollow">{monthLabel(row.to)}</a></p>
      </li>
    ))}</ul>
  );
}
