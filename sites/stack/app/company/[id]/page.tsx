import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";

import { STACK_CATEGORIES } from "../../../../../lib/stack/providers";
import { ABSENCE_NOTE, companyFaq, stackSummary, topicQuestion } from "../../../../../lib/stack/article";
import { THIN_STACK } from "../../../../../lib/stack/next-steps";
import { getCompany, getStackOverlap, resolveAddress } from "../../../../../lib/stack/queries";
import { topicsForCategories } from "../../../../../lib/stack/topics";
import { SITE_URL } from "../../../brand";
import { getSwitches } from "../../../cached";
import { AboutFacts } from "../../../components/about";
import { Correction } from "../../../components/correction";
import { SwitchList } from "../../../components/switch-list";
import { JsonLd, breadcrumbData, faqData, organizationData } from "../../../components/json-ld";
import { NextSteps } from "../../../components/next-steps";
import { PageNav } from "../../../components/page-nav";
import { EvidenceLinks } from "../../../components/evidence";
import { Logo } from "../../../components/logo";
import { RoleSwitch } from "../../../components/role-switch";
import { StackOverlap } from "../../../components/stack-overlap";
import { companyHref, companyToken, companyTopicHref, hostOf, idFromToken, plural, vendorHref } from "../../../links";

export const dynamic = "force-dynamic";
/** Topic pages listed before the rest fold away. */
const TOPICS = 8;
type Props = { params: Promise<{ id: string }> };
const load = cache(async (token: string) => {
  const address = await resolveAddress("company", token, idFromToken);
  if (address?.redirect) permanentRedirect(`/company/${address.redirect}`);
  const company = address ? await getCompany(address.id) : null;
  if (!company) return null;
  const categories = company.stack.map((tool) => tool.category).filter((category): category is NonNullable<typeof category> => Boolean(category));
  const topics = topicsForCategories(categories).map((topic) => ({ topic, tools: company.stack.filter((tool) => tool.category && (topic.categories as string[]).includes(tool.category)) }));
  const areas = [...new Set(STACK_CATEGORIES.map((category) => category.group))].map((group) => ({
    label: group, tools: company.stack.filter((tool) => STACK_CATEGORIES.some((category) => category.group === group && category.id === tool.category)).map((tool) => tool.name),
  })).filter((area) => area.tools.length);
  return { ...company, topics, summary: stackSummary(company.name, company.stack.map((tool) => tool.name), areas), faq: companyFaq(company.name, company.stack.length, topics) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const company = await load((await params).id);
  if (!company) return {};
  const title = `What ${company.name} uses: tech stack and tools`;
  // Thin pages stay reachable but out of the index until a source names a tool.
  return { title, description: company.summary, alternates: { canonical: companyHref(company) }, openGraph: { title, description: company.summary, url: companyHref(company) },
    robots: company.stack.length ? undefined : { index: false } };
}

export default async function CompanyPage({ params }: Props) {
  const company = await load((await params).id);
  if (!company) notFound();
  const host = hostOf(company.website);
  // Ranked by how uncommon the shared tools are. A company with too few tools keeps the plain shared-count list in the margin.
  const [overlap, switches] = await Promise.all([getStackOverlap(company.id), getSwitches()]);
  const moves = switches.filter((change) => change.company.id === company.id);
  const sections = [...STACK_CATEGORIES.map((category) => ({ id: category.id as string, label: category.label, tools: company.stack.filter((tool) => tool.category === category.id) })),
    { id: "other", label: "Other vendors", tools: company.stack.filter((tool) => !tool.category) }].filter((section) => section.tools.length);
  const topicLink = ({ topic, tools }: (typeof company.topics)[number]) => <li key={topic.slug}><Link href={companyTopicHref(company, topic)}>{topicQuestion(topic, company.name)}</Link> <span className="count">{tools.length}</span></li>;
  return (
    <>
      {company.faq.length ? <JsonLd data={faqData(company.faq)} /> : null}
      <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, { name: company.name, url: SITE_URL + companyHref(company) }])} />
      {host ? <JsonLd data={organizationData(company.name, host, company.about)} /> : null}
      <section className="intro entity">
        <Logo domain={host} size={48} />
        <div>
          <h1>What {company.name} uses</h1>
          {company.about.description ? <p>{company.about.description}</p> : null}
          {company.includes.length ? <p>Includes {company.includes.map((item) => item.name).join(", ")}, whose {company.includes.length > 1 ? "websites now lead" : "website now leads"} to {company.name}.</p> : null}
          <p>{company.summary}{company.stack.length ? ` ${ABSENCE_NOTE(company.name)}` : ""}</p>
          {company.sectors.length ? <p className="sectors">{company.sectors.map((sector) => <Link key={sector.id} href={`/?cohort=${encodeURIComponent(`sector:${sector.id}`)}`} title={`What ${sector.label} companies use`}>{sector.label}</Link>)}</p> : null}
          {company.asVendor ? <RoleSwitch current="company" companyHref={companyHref(company)} vendorHref={vendorHref({ ...company.asVendor, name: company.name })} tools={company.stack.length} users={company.asVendor.companies} /> : null}
        </div>
        <Link className="button" href={`/compare?c=${companyToken(company)}`}>Compare stack</Link>
      </section>
      <AboutFacts host={host} about={company.about} />
      <PageNav links={[overlap ? { href: "#overlap", label: "Stack overlap" } : null, moves.length ? { href: "#changes", label: "List changes" } : null]} />
      <div className="split">
        <section>
          <h2>{company.stack.length ? plural(company.stack.length, "tool") : "Stack"}</h2>
          {sections.length ? (
            <table className="ledger stack">
              <thead><tr><th scope="col">Category</th><th scope="col">Tool</th><th scope="col">Evidence</th></tr></thead>
              {sections.map((section) => (
                <tbody key={section.id}>
                  {section.tools.map((tool, index) => (
                    <tr key={tool.id}>
                      {index === 0 ? <td rowSpan={section.tools.length}>{section.id === "other" ? section.label : <Link href={`/category/${section.id}`}>{section.label}</Link>}</td> : null}
                      <th scope="row"><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} />{tool.name}</Link></th>
                      <td><EvidenceLinks evidence={tool.evidence} /></td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          ) : <p className="empty">No public evidence found for {company.name} yet.</p>}
        </section>
        <aside>
          {overlap ? (
            <>
              <h2>Closest stacks</h2>
              <ol className="paired">{overlap.companies.slice(0, 5).map((other) => (
                <li key={other.id}><Link href={companyHref(other)}><Logo domain={hostOf(other.website)} /><span className="name">{other.name}</span><span className="count">{other.shared} shared</span></Link></li>
              ))}</ol>
              <p className="jump-to"><a href="#overlap">See what they share</a></p>
            </>
          ) : company.similar.length ? (
            <>
              <h2>Closest stacks</h2>
              <ol className="paired">{company.similar.map((other) => (
                <li key={other.id}><Link href={companyHref(other)}><Logo domain={hostOf(other.website)} /><span className="name">{other.name}</span><span className="count">{other.shared} shared</span></Link></li>
              ))}</ol>
            </>
          ) : null}
          {company.batch || company.lists.length ? (
            <>
              <h2>Listed in</h2>
              <ul className="lists">
                {company.batch ? <li>Y Combinator, {company.batch}</li> : null}
                {company.lists.map((list) => <li key={list.url}><a href={list.url} target="_blank" rel="noopener noreferrer">{list.title}</a>{list.rank ? `, ranked ${list.rank}` : ""}</li>)}
              </ul>
            </>
          ) : null}
          {company.topics.length ? (
            <>
              <h2>By topic</h2>
              <ul className="lists">{company.topics.slice(0, TOPICS).map(topicLink)}</ul>
              {company.topics.length > TOPICS ? <details className="more-topics"><summary>{company.topics.length - TOPICS} more topics</summary><ul className="lists">{company.topics.slice(TOPICS).map(topicLink)}</ul></details> : null}
            </>
          ) : null}
        </aside>
      </div>
      {overlap ? (
        <section className="block" id="overlap">
          <h2>Stack overlap</h2>
          <p className="lede">The companies whose known tools come closest to {company.name}’s {overlap.tools}. Uncommon tools count for more than ones nearly everyone uses,
            so the order is not simply the number shared. Each row names the least common tools the two have in common.</p>
          <StackOverlap company={company} tools={overlap.tools} rows={overlap.companies} />
        </section>
      ) : null}
      {moves.length ? (
        <section className="block" id="changes">
          <h2>Changes to its vendor list</h2>
          <p className="lede">Tools that left {company.name}’s published vendor list as others of the same kind joined it. The list does not say why, or that one replaced the other.</p>
          <SwitchList rows={moves} hideCompany />
        </section>
      ) : null}
      {company.stack.length < THIN_STACK ? <NextSteps company={company} withShared={!overlap} /> : null}
      <Correction kind="company" id={company.id} name={company.name} />
    </>
  );
}
