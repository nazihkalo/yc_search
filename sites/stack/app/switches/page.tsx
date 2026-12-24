import type { Metadata } from "next";
import Link from "next/link";

import { one, type Params } from "../../../../lib/stack/finder";
import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { categoryById } from "../../../../lib/stack/queries";
import { getSwitches } from "../../cached";
import { SwitchList } from "../../components/switch-list";
import { plural } from "../../links";

export const dynamic = "force-dynamic";
const PAGE = 100;
export const metadata: Metadata = { title: "Who changed tools", description: "Tools that companies dropped from and added to their published vendor lists, with the archived pages that show it.", alternates: { canonical: "/switches" } };

export default async function SwitchesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const category = categoryById(one(params.category));
  const all = await getSwitches();
  const rows = category ? all.filter((change) => change.category === category.id) : all;
  const shown = Math.max(1, Math.min(100, Math.floor(Number(one(params.pages))) || 1)) * PAGE;
  const counts = new Map<string, number>();
  for (const change of all) counts.set(change.category, (counts.get(change.category) ?? 0) + 1);
  return (
    <>
      <section className="intro"><h1>Who changed tools</h1><p>Companies publish lists of the vendors they rely on. These lists dropped one tool and added another of the same kind. A list does not say why, or that one replaced the other, so check the two archived pages. <Link href="/method">How changes are found</Link></p></section>
      {counts.size > 1 ? (
        <nav className="quick" aria-label="Categories">
          <Link href="/switches" aria-current={category ? undefined : "true"}>All <span>{all.length.toLocaleString("en-US")}</span></Link>
          {STACK_CATEGORIES.filter((item) => counts.has(item.id)).map((item) => <Link key={item.id} href={`/switches?category=${item.id}`} aria-current={item.id === category?.id ? "true" : undefined}>{item.label} <span>{counts.get(item.id)}</span></Link>)}
        </nav>
      ) : null}
      {rows.length ? <SwitchList rows={rows.slice(0, shown)} /> : <p className="empty">{category ? <>No change found in {category.label}. <Link href="/switches">See every category</Link>.</> : "No changes have been found yet."}</p>}
      {rows.length > shown ? <p className="act"><Link className="button" scroll={false} href={`/switches?${new URLSearchParams({ ...(category ? { category: category.id } : {}), pages: String(shown / PAGE + 1) })}`}>Show {Math.min(PAGE, rows.length - shown)} more of {plural(rows.length - shown, "change")}</Link></p> : null}
    </>
  );
}
