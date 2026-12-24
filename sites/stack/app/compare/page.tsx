import type { Metadata } from "next";
import Link from "next/link";

import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { getCompanies, getStack } from "../../../../lib/stack/queries";
import { getMostDocumented } from "../../cached";
import { Logo } from "../../components/logo";
import { CompareTabs } from "../../components/compare-tabs";
import { SearchBox } from "../../components/search-box";
import { companyHref, companyToken, hostOf, idFromToken, vendorHref } from "../../links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare stacks", description: "Put company stacks side by side and see which tools they share.", alternates: { canonical: "/compare" } };
const MAX = 4;

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const tokens = [(await searchParams).c ?? []].flat();
  const ids = [...new Set(tokens.map(idFromToken).filter((id): id is number => id !== null))].slice(0, MAX);
  const companies = await getCompanies(ids);
  const stacks = await Promise.all(companies.map((company) => getStack(company.id)));
  const suggestions = companies.length < 2 ? (await getMostDocumented("all", 10)).filter((company) => !ids.includes(company.id)) : [];
  const selected = companies.map(companyToken);
  const href = (next: string[]) => `/compare${next.length ? `?${new URLSearchParams(next.map((token) => ["c", token]))}` : ""}`;
  const uses = new Map<number, number>();
  for (const stack of stacks) for (const tool of stack) uses.set(tool.id, (uses.get(tool.id) ?? 0) + 1);
  const rows = STACK_CATEGORIES.filter((category) => stacks.some((stack) => stack.some((tool) => tool.category === category.id)));

  return (
    <>
      <section className="intro"><h1>Compare stacks</h1><CompareTabs current="companies" /><p>Pick up to four companies. Tools used by more than one are highlighted.</p></section>
      {companies.length < MAX ? <div className="picker"><SearchBox compareWith={selected} /></div> : null}
      {suggestions.length ? <p className="suggest">Well documented: {suggestions.map((company, index) => <span key={company.id}>{index ? ", " : ""}<Link href={href([...selected, companyToken(company)])}>{company.name}</Link></span>)}</p> : null}
      {companies.length ? (
        <div className="scroll" role="region" aria-label="Stack comparison" tabIndex={0}>
          <table className="ledger compare">
            <thead><tr><th scope="col">Category</th>{companies.map((company) => (
              <th scope="col" key={company.id}><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} />{company.name}</Link>
                <Link className="remove" href={href(selected.filter((token) => token !== companyToken(company)))} aria-label={`Remove ${company.name}`}>Remove</Link></th>
            ))}</tr></thead>
            <tbody>{rows.map((category) => (
              <tr key={category.id}><td><Link href={`/category/${category.id}`}>{category.label}</Link></td>
                {stacks.map((stack, index) => {
                  const tools = stack.filter((tool) => tool.category === category.id);
                  return <td key={companies[index].id}>{tools.length ? <ul>{tools.map((tool) => <li key={tool.id}><Link className={(uses.get(tool.id) ?? 0) > 1 ? "shared" : undefined} href={vendorHref(tool)}>{tool.name}</Link></li>)}</ul> : <span className="unknown">No evidence</span>}</td>;
                })}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
