import type { Metadata } from "next";
import Link from "next/link";

import { EXPORT_ROWS, FIND_PAGE, many, MAX_TOOLS, one, yearsLabel, type Params } from "../../../../lib/stack/finder";
import { peerParams } from "../../../../lib/stack/peers";
import { findCompanies, getToolsByToken } from "../../../../lib/stack/tool-queries";
import { boardJobs, getCohorts } from "../../cached";
import { EvidenceLinks } from "../../components/evidence";
import { Logo } from "../../components/logo";
import { PeerPicker } from "../../components/peer-picker";
import { ToolBoard } from "../../components/tool-board";
import { companyHref, findHref, hostOf, idFromToken, plural, vendorHref } from "../../links";
import { groupOf } from "../../request";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<Params> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: "Find companies by the tools they use", description: "List the companies with public evidence of using some tools and not others, by sector and founding year, and download the list.",
    alternates: { canonical: "/find" }, robots: Object.keys(await searchParams).length ? { index: false } : undefined };
}

export default async function FindPage({ searchParams }: Props) {
  const params = await searchParams;
  const group = groupOf(params);
  const [cohorts, uses, listed] = await Promise.all([getCohorts(), getToolsByToken(many(params.with), idFromToken), getToolsByToken(many(params.without), idFromToken)]);
  const lacks = listed.filter((tool) => !uses.some((other) => other.id === tool.id));
  const page = Math.max(1, Math.min(1000, Math.floor(Number(one(params.page))) || 1));
  const { total, companies } = await findCompanies(uses.map((tool) => tool.id), lacks.map((tool) => tool.id), group, (page - 1) * FIND_PAGE, FIND_PAGE);
  const href = findHref(uses, lacks, peerParams(group));
  const pageHref = (next: number) => `${href}${next > 1 ? `&page=${next}` : ""}`;
  const pages = Math.ceil(total / FIND_PAGE);
  const names = (tools: { name: string }[], word: string) => tools.map((tool) => tool.name).join(`, `).replace(/, ([^,]*)$/, ` ${word} $1`);
  const label = (id: string) => cohorts.find((cohort) => cohort.id === id)?.label;
  const narrowed = [label(group.sector), label(group.list), yearsLabel(group)].filter(Boolean).join(", ");
  const picked = [...uses, ...lacks.map((tool) => ({ ...tool, without: true }))].map(({ id, name, slug, domain, ...rest }) => ({ id, name, slug, domain, without: "without" in rest }));
  const jobs = await boardJobs();
  return (
    <>
      <section className="opening"><h1>{uses.length ? <>Who uses {names(uses, "and")}{lacks.length ? <> but not {names(lacks, "or")}</> : null}</> : "Who uses what"}</h1>
        {uses.length ? null : <p>Tap a tool to see the companies that use it. Tap more to narrow the list.</p>}
        <PeerPicker group={group} cohorts={cohorts} label="Which companies" href={(next) => findHref(uses, lacks, next)} /></section>
      <ToolBoard page="/find" jobs={jobs} picked={picked} max={MAX_TOOLS} extra={peerParams(group).toString()} />
      {uses.length ? (
        <section className="found-list" id="results">
          <div className="block-head"><h2>{plural(total, "company", "companies")}</h2>
            {total ? <a className="more" href={href.replace("/find?", "/find/export?")} download>Download CSV</a> : null}</div>
          <p className="lede">{narrowed ? `${narrowed}. ` : ""}{lacks.length ? `Leaves out companies with public evidence of ${names(lacks, "or")}; one of these may still use it without saying so. ` : ""}
            {total > EXPORT_ROWS ? `The file holds the first ${EXPORT_ROWS.toLocaleString("en-US")}. ` : ""}{group.from !== null || group.to !== null ? "Companies with no known founding year are left out." : ""}</p>
          {companies.length ? (
            <div className="scroll" role="region" aria-label="Companies found" tabIndex={0}>
              <table className="ledger found">
                <thead><tr><th scope="col">Company</th><th scope="col">Founded</th>{uses.map((tool) => <th scope="col" key={tool.id}><Link href={vendorHref(tool)}>{tool.name}</Link></th>)}</tr></thead>
                <tbody>{companies.map((company) => (
                  <tr key={company.id}>
                    <th scope="row"><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} />{company.name}</Link>{company.one_liner ? <p>{company.one_liner}</p> : null}</th>
                    <td>{company.year ?? <span className="unknown">Unknown</span>}</td>
                    {uses.map((tool) => <td key={tool.id}><EvidenceLinks evidence={company.evidence.filter((item) => item.vendorId === tool.id)} /></td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="empty">{total ? "There is nothing on this page of the list." : "No company matches. Try fewer tools or a wider group."}</p>}
          {pages > 1 ? (
            <nav className="pages" aria-label="Pages">
              {page > 1 ? <Link href={pageHref(page - 1)}>Previous</Link> : null}<span>Page {page.toLocaleString("en-US")} of {pages.toLocaleString("en-US")}</span>{page < pages ? <Link href={pageHref(page + 1)}>Next</Link> : null}
            </nav>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
