import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { STACK_CATEGORIES } from "../../../../../lib/stack/providers";
import { getCompany } from "../../../../../lib/stack/queries";
import { EvidenceLinks } from "../../../components/evidence";
import { Logo } from "../../../components/logo";
import { companyHref, companyToken, hostOf, idFromToken, plural, vendorHref } from "../../../links";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
const load = cache(async (token: string) => { const id = idFromToken(token); return id ? getCompany(id) : null; });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const company = await load((await params).id);
  return company ? { title: `${company.name} tech stack`, description: `${plural(company.stack.length, "tool")} used by ${company.name}, with a public source for each.` } : {};
}

export default async function CompanyPage({ params }: Props) {
  const company = await load((await params).id);
  if (!company) notFound();
  const host = hostOf(company.website);
  const sections = [...STACK_CATEGORIES.map((category) => ({ id: category.id as string, label: category.label, tools: company.stack.filter((tool) => tool.category === category.id) })),
    { id: "other", label: "Other vendors", tools: company.stack.filter((tool) => !tool.category) }].filter((section) => section.tools.length);
  return (
    <>
      <section className="intro entity">
        <Logo domain={host} size={48} />
        <div>
          <h1>{company.name}</h1>
          <p>{company.one_liner ? `${company.one_liner.replace(/\.$/, "")}. ` : ""}{host ? <a href={`https://${host}`} target="_blank" rel="noopener noreferrer">{host}</a> : null}</p>
          {company.sectors.length ? <p className="sectors">{company.sectors.map((sector) => <Link key={sector.id} href={`/?cohort=${encodeURIComponent(`sector:${sector.id}`)}`} title={`What ${sector.label} companies use`}>{sector.label}</Link>)}</p> : null}
        </div>
        <Link className="button" href={`/compare?c=${companyToken(company)}`}>Compare stack</Link>
      </section>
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
                      <th scope="row"><Link href={vendorHref(tool)}><Logo domain={tool.domain} />{tool.name}</Link></th>
                      <td><EvidenceLinks evidence={tool.evidence} /></td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          ) : <p className="empty">No public evidence found for {company.name} yet.</p>}
        </section>
        <aside>
          {company.asVendor ? <p className="note">{company.name} is also a tool in this index, <Link href={vendorHref({ id: company.asVendor.id, name: company.name })}>used by {plural(company.asVendor.companies, "company", "companies")}</Link>.</p> : null}
          {company.similar.length ? (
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
        </aside>
      </div>
    </>
  );
}
