import type { Metadata } from "next";

import { STALE_MONTHS, STRENGTH_LABEL, STRENGTH_NOTE } from "../../../../lib/stack/freshness";
import { EVIDENCE_LABEL } from "../../../../lib/stack/queries";
import { KEPT_MIN_LISTED } from "../../../../lib/stack/kept";
import { MAP_MIN_DATED, RIVAL_MAX_RATIO, RIVAL_MIN_EXPECTED, RIVAL_MIN_STACK } from "../../../../lib/stack/tool-map";
import { MAX_LOSS } from "../../../../lib/stack/switches";
import { RATES_DATE } from "../../../../lib/stack/pricing/currency";
import { getCoverage } from "../../cached";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Method", description: "Where the data comes from, how companies are matched, and what the counts do not show.", alternates: { canonical: "/method" } };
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
      {totals.uncategorised ? <p>Another {n(totals.uncategorised)} names read from the same pages are not yet sorted into a category. Some are not tools at all (a service, a team or a stray phrase). Their pairs are counted above, but they are not counted or listed as tools until they are categorised.</p> : null}
      <h2>Where the evidence comes from</h2>
      <p>Companies disclose vendors on their subprocessor, security and privacy pages. Vendors publish customers on their own sites; {crawled} vendor sites are crawled. A few pairs come from a company’s own post about a tool it runs, such as an engineering post on its own site; these are added by hand, each with a sentence quoted from the post. Each pair links to the page that supports it.</p>
      <table className="ledger"><thead><tr><th scope="col">Evidence</th><th scope="col">Pairs</th></tr></thead>
        <tbody>{kinds.map((row) => <tr key={row.kind}><th scope="row">{EVIDENCE_LABEL[row.kind]}</th><td>{n(row.edges)}</td></tr>)}</tbody></table>
      <h2>How strong the evidence is</h2>
      <table className="ledger"><thead><tr><th scope="col">Mark</th><th scope="col">Meaning</th></tr></thead>
        <tbody>{(["strong", "good", "light"] as const).map((strength) => <tr key={strength}><th scope="row">{STRENGTH_LABEL[strength]}</th><td>{STRENGTH_NOTE[strength]}.</td></tr>)}</tbody></table>
      <p>The month beside each source is when it was last seen naming the tool, not when the company started or stopped using it. A source last seen more than {STALE_MONTHS} months ago is marked “last seen”. A customer story can stay online long after a company has moved on.</p>
      <h2>How customers are matched</h2>
      <p>A customer story is matched when it links to the company’s own domain. Without that link, the name must belong to exactly one company that also owns the matching domain. Anything less is held back and not counted.</p>
      <table className="ledger"><thead><tr><th scope="col">Held back because</th><th scope="col">Mentions</th></tr></thead>
        <tbody>{held.map((row) => <tr key={row.resolution}><th scope="row">{HELD[row.resolution] ?? row.resolution}</th><td>{n(row.n)}</td></tr>)}</tbody></table>
      <h2>How the index grows</h2>
      <p>Every company with a known stack is also checked as a vendor: if it publishes its own customers, those are read too, and a customer named by two vendors is added to the index. Each pass can therefore reach companies that no list mentions.</p>
      <h2>How lists are followed over time</h2>
      <p>Subprocessor pages change as companies add and drop vendors. Archived copies of those pages since 2020 come from the Internet Archive’s Wayback Machine, one per quarter at most, and are read with the same extractor as today’s pages. Where two copies list the same vendors, the copies between them are assumed to as well, so a vendor added and dropped again in between can be missed. A copy with fewer than three vendors, or a long table that yields few, is treated as unreadable and not counted. Only companies that publish a subprocessor list are included, which leans toward larger and more regulated companies.</p>
      <h2>How list changes are found</h2>
      <p>A change is shown when one archived copy of a company’s vendor list names a tool, the next does not, and that next copy adds another tool of the same category. The dropped tool must stay off every later copy and have no evidence today; the added one must appear again later. Changes are skipped when the list lost more than {MAX_LOSS * 100}% of its vendors at once, when the copies are more than two years apart, or when the two names look like one vendor. A company may use a tool without listing it, so a dropped name is not proof that it stopped.</p>
      <h2 id="kept">How “still listed two years on” is worked out</h2>
      <p>Each company’s newest archived vendor list, if less than a year old, is set against its copy from about two years earlier (one and a half to three years). A tool on the old copy counts as kept if any of the company’s newest lists names it, or if there is other evidence of it today. Lists that lost more than {MAX_LOSS * 100}% of their vendors are skipped, and a tool needs {KEPT_MIN_LISTED} companies before its share is shown.</p>
      <h2 id="map">How the map of tools is drawn</h2>
      <p>The map counts only tools that companies name themselves. Vendors publish their largest and oldest customers, which would make a tool look older than its users are. A tool needs {MAP_MIN_DATED} companies with a known founding year to be placed. Company counts are on a scale where each step multiplies, so small tools stay readable beside large ones.</p>
      <h2 id="rivals">How “either, or” rivals are found</h2>
      <p>Among companies that name at least {RIVAL_MIN_STACK} tools, two tools for the same job are rivals when they appear together at most {RIVAL_MAX_RATIO * 100}% as often as they would if one choice had nothing to do with the other. The expected number is worked out among companies of similar age with lists of similar length, because young companies share many tools simply by being young. Pairs expected together fewer than {RIVAL_MIN_EXPECTED} times are left out.</p>
      <h2>Where company details come from</h2>
      <p>Descriptions, locations, founding years and links come from Y Combinator, the lists below, Wikidata and each company’s own homepage. “Around” marks a founding year estimated from the age of the company’s domain. A tool page shows them only when the tool shares its website and its name with a company in the index. Details nobody published are left out.</p>
      <h2 id="pricing">How prices are compared</h2>
      <p>Prices come from each tool’s own public pricing pages, checked about once a week. A language model copies the plans and prices off the page, with the words around each one; a price is kept only if the same number stands in those words on the page. The model does no arithmetic.</p>
      <p>The rest is fixed rules. Yearly prices are divided into months, and usage prices are converted to one unit, such as 1,000 emails or 1M tokens. A price whose unit cannot be converted with certainty is shown as printed and left out of rankings. Work priced in credits is converted at the tool’s own credit price, and marked as such.</p>
      <p>The calculator picks the cheapest published plan whose allowance or usage price covers everything entered. If a page does not say what something costs, the tool gets no figure. A tool that sells pay as you go before any subscription is shown by its rate, such as a price per 1,000 searches, because its larger plans are for heavy use. Prices in other currencies are converted at the European Central Bank’s rate of {new Date(RATES_DATE).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })} and marked “≈”. Discounts, taxes, one-off fees and limits a page states only in words are not included, so check the vendor’s page before you buy.</p>
      <h2>How sectors are assigned</h2>
      <p>A company’s sector comes from Y Combinator’s own labels where they exist, and otherwise from keywords in the company’s description of itself. A company that sells a tool tracked here is also grouped with the other vendors of that tool. Keyword rules misfile some companies, and a company with no description has no sector.</p>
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
