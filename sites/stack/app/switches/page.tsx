import type { Metadata } from "next";
import Link from "next/link";

import { one, type Params } from "../../../../lib/stack/finder";
import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { categoryById } from "../../../../lib/stack/queries";
import { slotFor } from "../../../../lib/stack/slots";
import type { ListedTool } from "../../../../lib/stack/switches";
import { getSwitches } from "../../cached";
import { SwitchList } from "../../components/switch-list";
import { JobIcon } from "../../components/icons";
import { Logo } from "../../components/logo";
import { plural, vendorHref } from "../../links";

export const dynamic = "force-dynamic";
const PAGE = 100;
export const metadata: Metadata = { title: "Who switched tools", description: "Tools that companies dropped from and added to their published vendor lists, with the archived pages that show it.", alternates: { canonical: "/switches" } };

export default async function SwitchesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const category = categoryById(one(params.category));
  const all = await getSwitches();
  const rows = category ? all.filter((change) => change.category === category.id) : all;
  const shown = Math.max(1, Math.min(100, Math.floor(Number(one(params.pages))) || 1)) * PAGE;
  const counts = new Map<string, number>();
  for (const change of all) counts.set(change.category, (counts.get(change.category) ?? 0) + 1);
  // One mention is a company's story; two or more is worth a list.
  const tally = (side: "added" | "dropped") => { const seen = new Map<number, { tool: ListedTool; count: number }>(); for (const change of rows) for (const tool of change[side]) seen.set(tool.id, { tool, count: (seen.get(tool.id)?.count ?? 0) + 1 }); return [...seen.values()].filter((item) => item.count > 1).sort((a, b) => b.count - a.count || a.tool.name.localeCompare(b.tool.name)).slice(0, 5); };
  const gained = tally("added"), lost = tally("dropped");
  return (
    <>
      <section className="opening"><h1>Who switched</h1><p>Companies whose published vendor list dropped one tool and added another for the same job. A list doesn’t say why, so check the archived pages. <Link href="/method">How switches are found</Link></p></section>
      {gained.length || lost.length ? <div className="tides">{([["Added most", gained], ["Dropped most", lost]] as const).map(([title, list]) => list.length ? <section key={title}><h2>{title}</h2><ul>{list.map(({ tool, count }) => <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={32} /><span className="name">{tool.name}</span><b>{count}×</b></Link></li>)}</ul></section> : null)}</div> : null}
      {counts.size > 1 ? (
        <nav className="peers" aria-label="Categories">
          <Link href="/switches" aria-current={category ? undefined : "true"}>All <span>{all.length.toLocaleString("en-US")}</span></Link>
          {STACK_CATEGORIES.filter((item) => counts.has(item.id)).map((item) => <Link key={item.id} href={`/switches?category=${item.id}`} aria-current={item.id === category?.id ? "true" : undefined}><JobIcon category={item.id} size={15} />{slotFor(item.id)?.label ?? item.label} <span>{counts.get(item.id)}</span></Link>)}
        </nav>
      ) : null}
      {rows.length ? <SwitchList rows={rows.slice(0, shown)} /> : <p className="empty">{category ? <>No change found in {category.label}. <Link href="/switches">See every category</Link>.</> : "No changes have been found yet."}</p>}
      {rows.length > shown ? <p className="act"><Link className="button" scroll={false} href={`/switches?${new URLSearchParams({ ...(category ? { category: category.id } : {}), pages: String(shown / PAGE + 1) })}`}>Show {Math.min(PAGE, rows.length - shown)} more of {plural(rows.length - shown, "change")}</Link></p> : null}
    </>
  );
}
