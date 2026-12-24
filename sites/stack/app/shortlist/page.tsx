import type { Metadata } from "next";
import Link from "next/link";

import { groupParams, isAnyone, one, yearsLabel, type Params } from "../../../../lib/stack/finder";
import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { categoryById } from "../../../../lib/stack/queries";
import { getCohorts, getShortlist } from "../../cached";
import { GroupFields } from "../../components/group-fields";
import { Logo } from "../../components/logo";
import { companyHref, findHref, inOrder, plural, vendorHref, versusHref } from "../../links";
import { groupOf } from "../../request";

export const dynamic = "force-dynamic";
const SHOWN = 10;
/** Shares of a smaller group than this swing on one or two companies. */
const FEW = 20;
type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: "Shortlist tools by companies like yours", description: "Pick a kind of tool and a group of companies by sector, list and founding year, and see which tools they use.",
    alternates: { canonical: "/shortlist" }, robots: Object.keys(await searchParams).length ? { index: false } : undefined };
}
const ANYONE = { sector: "", list: "", from: null, to: null };
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

export default async function ShortlistPage({ searchParams }: Props) {
  const params = await searchParams;
  const group = groupOf(params), category = categoryById(one(params.category));
  const everyone = isAnyone(group);
  const [cohorts, result, all] = await Promise.all([getCohorts(), category ? getShortlist(category.id, group) : null, category && !everyone ? getShortlist(category.id, ANYONE) : null]);
  const label = (id: string) => cohorts.find((cohort) => cohort.id === id)?.label;
  const who = [label(group.sector), label(group.list), yearsLabel(group)].filter(Boolean).join(", ");
  const tools = result?.tools.slice(0, SHOWN) ?? [];
  const usual = new Map(all?.tools.map((tool) => [tool.id, tool.companies]));
  return (
    <>
      <section className="intro"><h1>Shortlist tools</h1><p>Describe companies like yours, and see what they use for one job. The address holds your choices, so you can share it.</p></section>
      <form action="/shortlist" className="ask narrow" key={`${category?.id} ${groupParams(group)}`}>
        <label><span>What you need</span><select name="category" required defaultValue={category?.id ?? ""}>
          <option value="" disabled>Choose a category</option>
          {[...new Set(STACK_CATEGORIES.map((item) => item.group))].map((name) => <optgroup key={name} label={name}>{STACK_CATEGORIES.filter((item) => item.group === name).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>)}
        </select></label>
        <GroupFields group={group} cohorts={cohorts} />
        <button type="submit" className="button">Show tools</button>
      </form>
      {category && result ? (
        <section className="block">
          <h2>{category.label}{who ? `: ${who}` : ""}</h2>
          <p className="lede">{result.companies ? <>Share of the {plural(result.companies, "company", "companies")} in this group with a known tool of this kind. A company can use more than one.
            {result.companies < FEW ? " That is a small group, so treat the order as a hint." : ""}{group.from !== null || group.to !== null ? " Companies with no known founding year are left out." : ""}</> : null}</p>
          {tools.length ? (
            <>
              {tools.length > 1 ? <p className="act"><Link className="button" href={versusHref(inOrder(tools.slice(0, 3)))}>Compare the top {Math.min(3, tools.length)}</Link></p> : null}
              <ol className="ranking shortlist">{tools.map((tool) => {
                const before = usual.get(tool.id) ?? 0;
                return (
                  <li key={tool.id}>
                    <Link className="vendor" href={vendorHref(tool)}><Logo domain={tool.domain} size={28} /><span>{tool.name}</span></Link>
                    <div><div className="measure"><span className="bar" style={{ width: percent(tool.companies, tools[0].companies) }} aria-hidden="true" /><strong>{percent(tool.companies, result.companies)}</strong></div><small>{plural(tool.companies, "company", "companies")}{all && before ? `, against ${percent(before, all.companies)} of all companies` : ""}</small></div>
                    <p>{tool.examples.map((company, index) => <span key={company.id}>{index ? ", " : ""}<Link href={companyHref(company)}>{company.name}</Link></span>)}
                      {tool.companies > tool.examples.length ? <> and <Link href={findHref([tool], [], groupParams(group))}>{(tool.companies - tool.examples.length).toLocaleString("en-US")} more</Link></> : null}</p>
                  </li>
                );
              })}</ol>
              {result.tools.length > SHOWN ? <p className="caveat">{plural(result.tools.length - SHOWN, "more tool")} with fewer companies. <Link href={`/category/${category.id}`}>See the whole category</Link>.</p> : null}
              <p className="caveat">Counts are public evidence, not market share: vendors that publish more customer stories rank higher. <Link href="/method">How this is collected</Link></p>
            </>
          ) : <p className="empty">No company in this group has a known tool of this kind. Try a wider group.</p>}
        </section>
      ) : null}
    </>
  );
}
