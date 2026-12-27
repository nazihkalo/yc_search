import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { categoriesOf, inCategory } from "../../../../lib/stack/also";
import { many, MAX_TOOLS, one, type Params } from "../../../../lib/stack/finder";
import { TYPED_MIN_TOOLS } from "../../../../lib/stack/overlap";
import { ANYONE } from "../../../../lib/stack/peers";
import { categoryById, getToolsOverlap } from "../../../../lib/stack/queries";
import { matchTool, splitToolList } from "../../../../lib/stack/search-intent";
import { slotFor } from "../../../../lib/stack/slots";
import { findCompanies, getNeighbourTools, getToolsByToken } from "../../../../lib/stack/tool-queries";
import { boardJobs, getCatalog } from "../../cached";
import { Logo } from "../../components/logo";
import { ToolBoard } from "../../components/tool-board";
import { companyHref, findHref, hostOf, idFromToken, inOrder, plural, vendorHref, vendorToken, versusHref } from "../../links";

export const dynamic = "force-dynamic";
const MAX = 40;
/** The closest companies whose tools are pooled, and how many of them must use a tool for it to be suggested. */
const NEIGHBOURS = 25;
const SHOWN = 6;
const MIN_USERS = 3;
type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: "Compare your stack with other companies’", description: "Tap the tools you use to see which companies’ stacks come closest, and what they use that you don’t.",
    alternates: { canonical: "/my-stack" }, robots: Object.keys(await searchParams).length ? { index: false } : undefined };
}

export default async function MyStackPage({ searchParams }: Props) {
  const params = await searchParams;
  const typed = splitToolList(one(params.list), MAX);
  if (typed.length) {
    // Typed names become page addresses, so the link that is shared names tools and not what was pasted.
    const catalog = await getCatalog();
    const found = typed.map((name) => ({ name, match: matchTool(name, catalog) }));
    const next = new URLSearchParams();
    for (const token of new Set([...many(params.t, MAX), ...found.flatMap(({ match }) => match ? [vendorToken(match.tool)] : [])].slice(0, MAX))) next.append("t", token);
    for (const { name, match } of found) if (!match) next.append("unknown", name);
    for (const { name, match } of found) if (match && !match.exact) next.append("guess", `${name}→${match.tool.name}`);
    redirect(`/my-stack?${next}`);
  }
  const tools = await getToolsByToken(many(params.t, MAX), idFromToken);
  const unknown = many(params.unknown, MAX), guesses = many(params.guess, MAX);
  const own = tools.map((tool) => tool.id);
  const overlap = own.length >= TYPED_MIN_TOOLS ? await getToolsOverlap(own, NEIGHBOURS) : null;
  const extra = overlap ? await getNeighbourTools(overlap.companies.map((company) => company.id), own, Math.min(MIN_USERS, overlap.companies.length)) : [];
  const mine = new Set<string | null>(tools.flatMap(categoriesOf));
  const all = own.length ? await findCompanies(own.slice(0, MAX_TOOLS), [], ANYONE, 0, 6) : null;
  const jobs = await boardJobs();
  const suggestions = [...extra.filter((tool) => !mine.has(tool.category)), ...extra.filter((tool) => mine.has(tool.category))].slice(0, 8);
  return (
    <>
      <section className="opening"><h1>Tap what you use</h1><p>See whose stack comes closest to yours, and what they run that you don’t.</p></section>
      <div className="workbench">
        <div>
          <ToolBoard page="/my-stack" jobs={jobs} picked={tools} max={MAX}>
            <details className="paste"><summary>Paste a list instead</summary>
              <form action="/my-stack">{tools.map((tool) => <input key={tool.id} type="hidden" name="t" value={vendorToken(tool)} />)}
                <textarea name="list" rows={3} maxLength={3000} aria-label="Your tools, separated by commas or lines" placeholder="Stripe, Clerk, Postgres, Vercel…" /><button type="submit" className="button">Add these</button></form>
            </details>
          </ToolBoard>
        </div>
        <aside className="results" id="results" aria-live="polite">
          {unknown.length ? <p className="note">Not found: {unknown.join(", ")}.</p> : null}
          {guesses.length ? <p className="note">Read {guesses.map((guess) => guess.replace("→", " as ")).join(", ")}.</p> : null}
          {!tools.length ? <div className="waiting"><h2>Your closest companies</h2><p>Tap a tool to start. {TYPED_MIN_TOOLS} or more gives a real match.</p></div> : null}
          {overlap ? (
            <section>
              <h2>Closest to you</h2>
              <ol className="closest">{overlap.companies.slice(0, SHOWN).map((company) => (
                <li key={company.id}><Link href={companyHref(company)}>
                  <Logo domain={hostOf(company.website)} size={32} />
                  <span><strong className="name">{company.name}</strong><small>{company.shared} of its {plural(company.total, "tool")} match</small></span>
                  <span className="shared-tools" aria-hidden="true">{company.tools.slice(0, 5).map((tool) => <Logo key={tool.id} domain={tool.domain} tool={tool.name} size={20} />)}</span>
                </Link></li>
              ))}</ol>
            </section>
          ) : tools.length >= TYPED_MIN_TOOLS ? <p className="empty">No well-documented company shares enough of these. Add a few more.</p>
            : tools.length ? <p className="hint">{plural(TYPED_MIN_TOOLS - tools.length, "more tool")} for your closest companies.</p> : null}
          {suggestions.length && overlap ? (
            <section>
              <h2>They also run</h2>
              <ul className="also">{suggestions.map((tool) => {
                const rival = tools.find((item) => item.category === tool.category) ?? tools.find((item) => inCategory(item, tool.category));
                return <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span><strong className="name">{tool.name}</strong><small>{slotFor(tool.category)?.label ?? categoryById(tool.category)?.label} · {tool.companies} of {overlap.companies.length}</small></span></Link>
                  {rival ? <Link className="soft" href={versusHref(inOrder([rival, tool]))}>vs {rival.name}</Link> : null}</li>;
              })}</ul>
            </section>
          ) : null}
          {all && all.total ? (
            <section>
              <h2>{own.length === 1 ? `Uses ${tools[0].name}` : own.length > MAX_TOOLS ? `Uses your first ${MAX_TOOLS}` : own.length === 2 ? "Uses both" : `Uses all ${own.length}`}</h2>
              <ul className="faces">{all.companies.map((company) => <li key={company.id}><Link href={companyHref(company)} title={company.name}><Logo domain={hostOf(company.website)} size={28} /><span>{company.name}</span></Link></li>)}</ul>
              <p><Link href={findHref(tools.slice(0, MAX_TOOLS))}>{all.total === 1 ? "See the company" : `See all ${all.total.toLocaleString("en-US")} companies`}</Link></p>
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}
