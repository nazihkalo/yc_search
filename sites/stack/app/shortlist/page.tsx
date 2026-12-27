import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { inCategory } from "../../../../lib/stack/also";
import { isAnyone, one, yearsLabel, type Params } from "../../../../lib/stack/finder";
import { ANYONE, peerParams, peersOf } from "../../../../lib/stack/peers";
import { categoryById } from "../../../../lib/stack/queries";
import { slotFor, SLOTS } from "../../../../lib/stack/slots";
import { getCatalog, getCohorts, getShortlist } from "../../cached";
import { AlsoTools } from "../../components/also-tools";
import { JobStrip } from "../../components/job-strip";
import { Logo } from "../../components/logo";
import { Matchup } from "../../components/matchup";
import { PeerPicker } from "../../components/peer-picker";
import { jobHref } from "../../components/stack-board";
import { companyHref, findHref, hostOf, plural, vendorHref } from "../../links";
import { groupOf } from "../../request";

export const dynamic = "force-dynamic";
const SHOWN = 10;
/** Shares of a smaller group than this swing on one or two companies. */
const FEW = 20;
type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const category = categoryById(one((await searchParams).category));
  return { title: category ? `${category.label}: what companies like yours use` : "What companies like yours use", robots: { index: false } };
}
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** One job on the board, opened up. */
export default async function JobPage({ searchParams }: Props) {
  const params = await searchParams;
  const group = groupOf(params), category = categoryById(one(params.category));
  // Without a job there is nothing to open: the board shows them all.
  if (!category) redirect(isAnyone(group) ? "/" : `/?${peerParams(group)}`);
  const everyone = isAnyone(group);
  const [cohorts, result, all, catalog] = await Promise.all([getCohorts(), getShortlist(category.id, group), everyone ? null : getShortlist(category.id, ANYONE), getCatalog()]);
  const also = catalog.filter((tool) => tool.category !== category.id && inCategory(tool, category.id));
  const label = (id: string) => cohorts.find((cohort) => cohort.id === id)?.label;
  const who = everyone ? "companies" : peersOf(group)?.who ?? `companies in ${[label(group.sector), label(group.list)].filter(Boolean).join(" and ") || "this group"}${yearsLabel(group) ? `, ${yearsLabel(group)}` : ""}`;
  const tools = result.tools.slice(0, SHOWN), usual = new Map(all?.tools.map((tool) => [tool.id, tool.companies]));
  return (
    <>
      <section className="opening">
        <JobStrip current={category.id} jobs={SLOTS.map((slot) => ({ category: slot.category, label: slot.label, href: jobHref(slot.category, group) }))} />
        <h1>{slotFor(category.id)?.label ?? category.label}</h1>
        <p>{tools.length ? <>{percent(tools[0].companies, result.companies)} of {who} with a known tool for this use {tools[0].name}.</> : <>What {who} use for this.</>}</p>
        <PeerPicker group={group} cohorts={cohorts} href={(next) => `/shortlist?${new URLSearchParams([["category", category.id], ...next])}`} />
      </section>
      {tools.length ? (
        <>
          <ol className="picks">{tools.map((tool, index) => {
            const share = tool.companies / result.companies, before = all ? (usual.get(tool.id) ?? 0) / all.companies : 0;
            const lift = before ? share / before : 0;
            return (
              <li key={tool.id} className={index === 0 ? "first" : undefined}>
                <Link className="vendor" href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={index ? 32 : 48} /><span className="name">{tool.name}</span></Link>
                <div><span className="meter" aria-hidden="true"><span style={{ width: percent(tool.companies, result.companies) }} /></span>
                  <span className="reading"><strong>{percent(tool.companies, result.companies)}</strong> {plural(tool.companies, "company", "companies")}{tool.companies >= 5 && lift >= 1.4 ? <em>{lift.toFixed(1)}× the usual</em> : null}</span></div>
                <ul className="faces" aria-label={`Companies using ${tool.name}`}>
                  {tool.examples.map((company) => <li key={company.id}><Link href={companyHref(company)} title={company.name}><Logo domain={hostOf(company.website)} size={28} /><span>{company.name}</span></Link></li>)}
                  {tool.companies > tool.examples.length ? <li><Link className="rest" href={findHref([tool], [], peerParams(group))}>+{(tool.companies - tool.examples.length).toLocaleString("en-US")}</Link></li> : null}
                </ul>
              </li>
            );
          })}</ol>
          {tools.length > 1 ? (
            <section className="block">
              <h2>Can’t decide?</h2>
              <p className="lede">Put two side by side. Counts here are this group’s.</p>
              <div className="matchups">{[[0, 1], [0, 2], [1, 2]].flatMap(([a, b]) => tools[a] && tools[b] ? [<Matchup key={`${a}${b}`} tools={[tools[a], tools[b]]} label={slotFor(category.id)?.label ?? category.label} />] : [])}</div>
            </section>
          ) : null}
          <p className="caveat">Counted over the {plural(result.companies, "company", "companies")} here with a known tool for this job. A company can use more than one.{result.companies < FEW ? " That is a small group, so treat the order as a hint." : ""} {result.tools.length > SHOWN ? <Link href={`/category/${category.id}`}>See all {category.label}</Link> : null}</p>
        </>
      ) : <p className="empty">No company in this group has a known tool for this. Pick a wider group.</p>}
      <AlsoTools tools={also} category={category} />
    </>
  );
}
