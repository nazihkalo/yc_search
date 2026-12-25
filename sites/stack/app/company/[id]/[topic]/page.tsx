import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";

import { ABSENCE_NOTE, evidenceSentence, lastSeen, reachSentence, topicAnswer, topicQuestion } from "../../../../../../lib/stack/article";
import { categoryById, getCompaniesUsing, getCompany, resolveAddress } from "../../../../../../lib/stack/queries";
import { countStackCompanies, getReach, getVendors } from "../../../../cached";
import { coveringTopic, topicBySlug, topicForCategory, topicsForCategories } from "../../../../../../lib/stack/topics";
import { SITE_URL } from "../../../../brand";
import { EvidenceLinks } from "../../../../components/evidence";
import { JsonLd, breadcrumbData, faqData } from "../../../../components/json-ld";
import { Logo } from "../../../../components/logo";
import { companyHref, companyTopicHref, hostOf, idFromToken, plural, vendorHref } from "../../../../links";

// One page per company and topic: "What database does Cognition use?".
// Rendered from the live graph, so a new link makes or extends a page with no build step.
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string; topic: string }> };

const load = cache(async (token: string, slug: string) => {
  const topic = topicBySlug(slug);
  if (!topic) return null;
  const address = await resolveAddress("company", token, idFromToken);
  if (address?.redirect) permanentRedirect(`/company/${address.redirect}/${topic.slug}`);
  const company = address ? await getCompany(address.id) : null;
  if (!company) return null;
  const tools = company.stack.filter((tool) => tool.category && (topic.categories as string[]).includes(tool.category));
  if (!tools.length) return null;
  const held = new Set(company.stack.map((tool) => tool.category).filter((category): category is NonNullable<typeof category> => Boolean(category)));
  // Two addresses showing the same tools name one canonical: a category the broad
  // "database" page answers points there, and a broad topic that is one category here points to it.
  const matched = topic.categories.filter((category) => held.has(category));
  const preferred = coveringTopic(topic, held) ?? (topic.categories.length > 1 && !topic.always && matched.length === 1 ? topicForCategory(matched[0]) : topic);
  const canonical = companyTopicHref(company, preferred);
  return { company, topic, tools, held, canonical };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, topic } = await params;
  const page = await load(id, topic);
  if (!page) return {};
  const title = topicQuestion(page.topic, page.company.name).replace(/\?$/, "");
  const description = topicAnswer(page.company.name, page.topic, page.tools);
  return { title, description, alternates: { canonical: page.canonical }, openGraph: { title, description, url: page.canonical } };
}

export default async function CompanyTopicPage({ params }: Props) {
  const { id, topic: slug } = await params;
  const page = await load(id, slug);
  if (!page) notFound();
  const { company, topic, tools, held } = page;
  const toolIds = tools.map((tool) => tool.id);
  const [reach, total, peers, ranked] = await Promise.all([
    getReach(toolIds), countStackCompanies(), getCompaniesUsing(toolIds, company.id, 10),
    Promise.all(topic.categories.filter((category) => held.has(category)).map((category) => getVendors("all", category))),
  ]);
  const alternatives = ranked.flat().filter((vendor) => !toolIds.includes(vendor.id)).sort((a, b) => b.companies - a.companies).slice(0, 8);
  const related = topicsForCategories(held).filter((other) => other.slug !== topic.slug);
  const question = topicQuestion(topic, company.name);
  const answer = topicAnswer(company.name, topic, tools);
  const host = hostOf(company.website);

  return (
    <>
      <JsonLd data={faqData([{ question, answer }])} />
      <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, { name: company.name, url: SITE_URL + companyHref(company) }, { name: question, url: SITE_URL + page.canonical }])} />
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Home</Link> / <Link href={companyHref(company)}>{company.name}</Link></nav>
      <section className="intro entity">
        <Logo domain={host} size={48} />
        <div>
          <h1>{question}</h1>
          <p>{answer} {ABSENCE_NOTE(company.name)}</p>
        </div>
      </section>
      <div className="split">
        <section>
          <h2>{plural(tools.length, "tool")}</h2>
          <ol className="answers">
            {tools.map((tool) => {
              const category = tool.category ? categoryById(tool.category) : null;
              const seen = lastSeen(tool);
              return (
                <li key={tool.id}>
                  <h3><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={24} />{tool.name}</Link>{category ? <Link className="tag" href={`/category/${category.id}`}>{category.label}</Link> : null}</h3>
                  <p>{evidenceSentence(company.name, tool)}{seen ? ` Last confirmed ${seen}.` : ""}</p>
                  <p>{reachSentence(tool.name, reach.get(tool.id), total, category?.label ?? null)}</p>
                  <EvidenceLinks evidence={tool.evidence} />
                </li>
              );
            })}
          </ol>
        </section>
        <aside>
          {alternatives.length ? (
            <>
              <h2>Other options in use</h2>
              <ol className="paired">{alternatives.map((vendor) => (
                <li key={vendor.id}><Link href={vendorHref(vendor)}><Logo domain={vendor.domain} tool={vendor.name} /><span className="name">{vendor.name}</span><span className="count">{plural(vendor.companies, "company", "companies")}</span></Link></li>
              ))}</ol>
            </>
          ) : null}
          {peers.length ? (
            <>
              <h2>Companies using the same</h2>
              <ol className="paired">{peers.map((other) => (
                <li key={other.id}><Link href={companyTopicHref(other, topic)}><Logo domain={hostOf(other.website)} /><span className="name">{other.name}</span><span className="count">{other.shared} shared</span></Link></li>
              ))}</ol>
            </>
          ) : null}
          {related.length ? (
            <>
              <h2>More about {company.name}</h2>
              <ul className="lists">
                <li><Link href={companyHref(company)}>Full tech stack</Link></li>
                {related.map((other) => <li key={other.slug}><Link href={companyTopicHref(company, other)}>{topicQuestion(other, company.name)}</Link></li>)}
              </ul>
            </>
          ) : null}
        </aside>
      </div>
    </>
  );
}
