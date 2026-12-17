import type { Metadata } from "next";

import { EVIDENCE_LABEL, getCoverage } from "../../../../lib/stack/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Method", description: "Where the data comes from, how companies are matched, and what the counts do not show." };
const n = (value: number) => value.toLocaleString("en-US");
const HELD: Record<string, string> = {
  not_indexed: "The customer is not in the company index", unconfirmed_name: "The name matches a company, but that company’s domain does not confirm it",
  ambiguous_name: "More than one company has that name", ambiguous_domain: "More than one company shares that domain", unidentified: "The story does not clearly identify its customer",
};

export default async function MethodPage() {
  const { totals, kinds, held, sources, crawled } = await getCoverage();
  return (
    <article className="prose">
      <h1>Method</h1>
      <p>{n(totals.edges)} company and tool pairs across {n(totals.companies)} companies and {n(totals.vendors)} tools.{totals.latest ? ` Last updated ${totals.latest.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}.` : ""}</p>
      <h2>Where the evidence comes from</h2>
      <p>Companies disclose vendors on their subprocessor, security and privacy pages. Vendors publish customers on their own sites; {crawled} vendor sites are crawled. Each pair links to the page that supports it.</p>
      <table className="ledger"><thead><tr><th scope="col">Evidence</th><th scope="col">Pairs</th></tr></thead>
        <tbody>{kinds.map((row) => <tr key={row.kind}><th scope="row">{EVIDENCE_LABEL[row.kind]}</th><td>{n(row.edges)}</td></tr>)}</tbody></table>
      <h2>How customers are matched</h2>
      <p>A customer story is matched when it links to the company’s own domain. Without that link, the name must belong to exactly one company that also owns the matching domain. Anything less is held back and not counted.</p>
      <table className="ledger"><thead><tr><th scope="col">Held back because</th><th scope="col">Mentions</th></tr></thead>
        <tbody>{held.map((row) => <tr key={row.resolution}><th scope="row">{HELD[row.resolution] ?? row.resolution}</th><td>{n(row.n)}</td></tr>)}</tbody></table>
      <h2>What the counts do not show</h2>
      <ul>
        <li>Market share. A vendor that publishes many customer stories will rank above an equally popular one that publishes few.</li>
        <li>Current use. A company may have stopped using a tool since the page was written.</li>
        <li>Full stacks. A missing tool means no public evidence was found, not that the company does not use it.</li>
      </ul>
      <h2>Which companies are covered</h2>
      <p>{n(totals.indexed)} companies are tracked, from Y Combinator and these lists.</p>
      <table className="ledger"><thead><tr><th scope="col">Source</th><th scope="col">Companies</th></tr></thead>
        <tbody>{sources.map((row) => <tr key={row.url}><th scope="row"><a href={row.url} target="_blank" rel="noopener noreferrer">{row.title}</a></th><td>{n(row.companies)}</td></tr>)}</tbody></table>
    </article>
  );
}
