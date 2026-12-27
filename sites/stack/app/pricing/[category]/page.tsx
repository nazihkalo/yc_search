import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { inCategory } from "../../../../../lib/stack/also";
import type { Params } from "../../../../../lib/stack/finder";
import { measuresFor, needFrom, oneMeasure, sharedUnit, startingNeed } from "../../../../../lib/stack/pricing/compare";
import { headline } from "../../../../../lib/stack/pricing/estimate";
import { metricById } from "../../../../../lib/stack/pricing/metrics";
import { categoryById } from "../../../../../lib/stack/queries";
import { SITE_URL } from "../../../brand";
import { getCatalog, getPricing } from "../../../cached";
import { JsonLd, breadcrumbData } from "../../../components/json-ld";
import { Logo } from "../../../components/logo";
import { PriceBoard } from "../../../components/price-board";
import { boardTool, StartsAt, UnitPrices } from "../../../components/pricing";
import { pricingHref, vendorHref, versusHref } from "../../../links";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ category: string }>; searchParams: Promise<Params> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const category = categoryById((await params).category);
  return category ? { title: `${category.label} pricing compared`, description: `What ${category.label.toLowerCase()} tools cost: published plans and usage prices side by side, in the same units, with a calculator for your own use.`, alternates: { canonical: pricingHref(category.id) } } : {};
}

export default async function CategoryPricingPage({ params, searchParams }: Props) {
  const category = categoryById((await params).category);
  if (!category) notFound();
  const query = await searchParams, tools = (await getCatalog()).filter((tool) => inCategory(tool, category.id));
  const prices = new Map((await getPricing(tools.map((tool) => tool.id))).map((item) => [item.id, item]));
  // A tool nobody has looked at yet, or one without a pricing page, is no part of a price comparison.
  const listed = tools.filter((tool) => { const status = prices.get(tool.id)?.status; return status === "public" || status === "contact"; });
  const offers = listed.map((tool) => prices.get(tool.id)!.offer).filter((offer) => offer.plans.length || offer.rates.length);
  const asked = needFrom(query), need = asked ? oneMeasure(asked) : startingNeed(offers, category.id);
  const units = Object.keys(need).filter((id) => id !== "seats" && offers.filter((offer) => offer.rates.some((rate) => rate.metric === id && rate.price !== null)).length > 1).slice(0, 2);
  const published = listed.filter((tool) => prices.get(tool.id)!.status === "public"), top = published.slice(0, 2);
  return (
    <>
      <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, { name: "Pricing", url: `${SITE_URL}/pricing` }, { name: `${category.label} pricing`, url: SITE_URL + pricingHref(category.id) }])} />
      <section className="intro"><h1>{category.label} pricing</h1>
        <p>{published.length} of {listed.length} tools publish their prices. Pick what you would use, and each is priced on the cheapest plan that covers it.
          {top.length === 2 ? <> Or <Link href={versusHref(top)}>compare {top[0].name} and {top[1].name}</Link>.</> : null}</p></section>
      {listed.length ? <PriceBoard tools={listed.map((tool) => boardTool(tool, prices.get(tool.id), category.id))} measures={measuresFor(offers, need)} start={need} billing={query.billing === "yearly" ? "yearly" : "monthly"} free={query.free === "1"} item={typeof query.item === "string" ? query.item.slice(0, 60) : ""} /> : <p className="empty">No prices have been collected for this category yet.</p>}
      {published.length ? (
        <section className="block"><h2>Published prices</h2><p className="lede">Most widely used first. Prices are in the currency each page prints.</p>
          <div className="scroll" role="region" aria-label="Published prices" tabIndex={0}><table className="ledger price-table">
            <thead><tr><th scope="col">Tool</th><th scope="col">Starts at</th><th scope="col">Free plan</th><th scope="col">Charges by</th>{units.map((id) => <th scope="col" key={id}>{metricById(id)!.label}<small>{sharedUnit(offers, id).unit}</small></th>)}</tr></thead>
            <tbody>{published.map((tool) => { const { offer } = prices.get(tool.id)!, head = headline(offer); return (
              <tr key={tool.id}><th scope="row"><Link href={`${vendorHref(tool)}#pricing`}><Logo domain={tool.domain} tool={tool.name} size={24} />{tool.name}</Link></th>
                <td data-label="Starts at"><span><StartsAt offer={offer} category={category.id} /></span></td><td data-label="Free plan">{head.free ? "Yes" : <span className="unknown">None published</span>}</td><td data-label="Charges by">{head.models.join(", ")}</td>
                {units.map((id) => <td key={id} data-label={metricById(id)!.label}><UnitPrices offer={offer} metric={id} limit={2} divide={sharedUnit(offers, id).divide} /></td>)}</tr>); })}</tbody>
          </table></div>
        </section>
      ) : null}
      <p className="caveat">List prices from each tool’s own pricing page, before discounts, taxes and limits the page states only in words. <Link href="/method#pricing">How prices are compared</Link>. <Link href={`/category/${category.id}`}>See who uses these tools</Link>.</p>
    </>
  );
}
