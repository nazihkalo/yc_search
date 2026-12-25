"use client";

import Link from "next/link";
import { useState } from "react";

import { companyHref, hostOf, plural } from "../links";
import { track } from "./analytics";
import { Logo } from "./logo";

export type FeedRow = { id: number; name: string; slug: string | null; website: string | null; vendors: number; note: string; tools: { name: string; domain: string }[] };

/** Well documented companies, by founding year or by when they were added. A tab with no rows is not offered. */
export function CompanyFeed({ tabs }: { tabs: { id: string; label: string; rows: FeedRow[] }[] }) {
  const offered = tabs.filter((tab) => tab.rows.length);
  const [current, setCurrent] = useState(offered[0]?.id);
  const shown = offered.find((tab) => tab.id === current) ?? offered[0];
  if (!shown) return null;
  return (
    <>
      {offered.length > 1 ? (
        <div className="feed-tabs" role="group" aria-label="Which companies">
          {offered.map((tab) => <button key={tab.id} type="button" aria-pressed={tab.id === shown.id} onClick={() => { setCurrent(tab.id); track("feed_tab_selected", { tab: tab.id }); }}>{tab.label}</button>)}
        </div>
      ) : null}
      <ul className="feed">
        {shown.rows.map((row) => (
          <li key={row.id}>
            <Link href={companyHref(row)}>
              <Logo domain={hostOf(row.website)} size={32} />
              <span className="feed-who"><span className="name">{row.name}</span><span className="feed-note">{row.note}</span></span>
              <span className="feed-tools" aria-hidden="true">
                {row.tools.map((tool) => <span key={tool.domain} title={tool.name}><Logo domain={tool.domain} tool={tool.name} size={22} /></span>)}
                {row.vendors > row.tools.length ? <span className="feed-more">+{row.vendors - row.tools.length}</span> : null}
              </span>
              <span className="count"><strong>{row.vendors}</strong> {plural(row.vendors, "tool").replace(/^[\d,]+ /, "")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
