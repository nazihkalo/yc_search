import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { many, one, type Params } from "../../../../lib/stack/finder";
import { TYPED_MIN_TOOLS } from "../../../../lib/stack/overlap";
import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { getToolsOverlap } from "../../../../lib/stack/queries";
import { matchTool, splitToolList } from "../../../../lib/stack/search-intent";
import { getNeighbourTools, getToolsByToken, type NeighbourTool } from "../../../../lib/stack/tool-queries";
import { getCatalog } from "../../cached";
import { Logo } from "../../components/logo";
import { ToolPicker } from "../../components/tool-picker";
import { companyHref, hostOf, idFromToken, plural, vendorHref, vendorToken, versusHref } from "../../links";

export const dynamic = "force-dynamic";
const MAX = 40;
/** The closest companies whose tools are pooled, and how many of them must use a tool for it to be suggested. */
const NEIGHBOURS = 25;
const SHOWN = 10;
const MIN_USERS = 3;
type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: "Compare your stack with other companies", description: "Paste the tools you use to see which companies’ stacks come closest, and what they use that you don’t.",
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
  const covered = new Set(tools.map((tool) => tool.category));
  const label = (id: string) => STACK_CATEGORIES.find((category) => category.id === id)?.label ?? "";
  const rows = (list: NeighbourTool[], instead: boolean) => (
    <ol className="paired">{list.slice(0, 12).map((tool) => {
      const mine = instead ? tools.find((item) => item.category === tool.category) : undefined;
      return <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} /><span className="name">{tool.name} <small>{label(tool.category)}</small></span><span className="count">{tool.companies} of {overlap!.companies.length}</span></Link>
        {mine ? <Link className="soft" href={versusHref([mine, tool])}>Compare with {mine.name}</Link> : null}</li>;
    })}</ol>
  );
  const gaps = extra.filter((tool) => !covered.has(tool.category)), alternatives = extra.filter((tool) => covered.has(tool.category));
  return (
    <>
      <section className="intro"><h1>How does your stack compare?</h1><p>Add the tools you use to see the closest companies, and what they use that you don’t. Your list is kept in this page’s address, so anyone you send the link to can see it.</p></section>
      <form action="/my-stack" className="ask" key={own.join()}>
        <ToolPicker name="t" label="Your tools" initial={tools} max={MAX} />
        <label><span>Or paste a list</span><textarea name="list" rows={tools.length ? 2 : 4} maxLength={3000} placeholder="Stripe, Clerk, Postgres, Vercel…" /></label>
        <button type="submit" className="button">{tools.length ? "Update" : "Compare my stack"}</button>
      </form>
      {unknown.length ? <p className="note" role="status">Not found: {unknown.join(", ")}. Try the full name in the box above.</p> : null}
      {guesses.length ? <p className="note" role="status">Read as the nearest name: {guesses.map((guess) => guess.replace("→", " as ")).join(", ")}. Remove any that are wrong.</p> : null}
      {tools.length && tools.length < TYPED_MIN_TOOLS ? <p className="empty">Add at least {TYPED_MIN_TOOLS} tools to compare.</p> : null}
      {tools.length >= TYPED_MIN_TOOLS && !overlap ? <p className="empty">No company with a well-known stack shares enough of these tools. Add a few more.</p> : null}
      {overlap ? (
        <>
          <section className="block">
            <h2>Closest companies</h2>
            <p className="lede">Uncommon tools count for more than ones nearly everyone uses.</p>
            <div className="scroll" role="region" aria-label="Closest companies" tabIndex={0}>
              <table className="ledger">
                <thead><tr><th scope="col">Company</th><th scope="col">In common</th><th scope="col">Shared tools</th></tr></thead>
                <tbody>{overlap.companies.slice(0, SHOWN).map((company) => (
                  <tr key={company.id}><th scope="row"><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} />{company.name}</Link></th>
                    <td>{company.shared} of its {plural(company.total, "tool")}</td>
                    <td>{company.tools.map((tool) => tool.name).join(", ")}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </section>
          {gaps.length || alternatives.length ? (
            <section className="block">
              <h2>What they use that you don’t</h2>
              <p className="lede">Tools named for at least {Math.min(MIN_USERS, overlap.companies.length)} of the {overlap.companies.length} closest companies. That others use a tool does not mean you need it.</p>
              <div className="halves">
                {gaps.length ? <div><h3>You listed nothing of this kind</h3>{rows(gaps, false)}</div> : null}
                {alternatives.length ? <div><h3>You use something else for this</h3>{rows(alternatives, true)}</div> : null}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </>
  );
}
