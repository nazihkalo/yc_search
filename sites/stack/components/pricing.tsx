import Link from "next/link";

import { money } from "../../../lib/stack/pricing/currency";
import { headline, meterRate, type UseRate } from "../../../lib/stack/pricing/estimate";
import { metricById, quoted } from "../../../lib/stack/pricing/metrics";
import type { Included, Offer, Plan, Rate } from "../../../lib/stack/pricing/normalize";
import type { VendorPricing } from "../../../lib/stack/pricing/queries";
import { leadOf, unitPrices } from "../../../lib/stack/pricing/compare";
import type { BoardTool } from "./price-board";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
/** What a plan price is for: "a month", "per user a month", or the page's own words. */
export function perWords(per: string, label: string | null) {
  if (per === "account") return "a month";
  const metric = metricById(per);
  // Plan prices are for one unit, whatever quantity the metric's own rates are stated per.
  if (metric) return `per ${metric.noun.replace(/s$/, "")} a month`;
  return `${(label ?? "per unit").replace(/\s*(\/|per|a)\s*(mo|month)\.?$/i, "")} a month`;
}

export const compact = (value: number) => value.toLocaleString("en-US", value >= 10_000 ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: 2 });
const includes = (item: Included) => { const metric = metricById(item.metric)!; return `${item.quantity === null ? "Unlimited" : compact(item.quantity)} ${item.quantity === 1 ? metric.noun.replace(/s$/, "") : metric.noun}`; };

const meterParts = (use: UseRate, currency: string) => {
  const { price, unit } = quoted(metricById(use.metric)!, use.price);
  return { amount: `${use.from ? "From " : ""}${use.metric === "payment_percent" ? `${use.price}%` : money(price, currency)}`, unit };
};

export function StartsAt({ offer, category }: { offer: Offer; category?: string | null }) {
  const head = headline(offer, leadOf(category));
  if (head.use) {
    const { amount, unit } = meterParts(head.use, offer.currency);
    return <><strong>{amount}</strong><small>{unit}</small>{head.from ? <small>Plans from {money(head.from.amount, offer.currency)} {perWords(head.from.per, head.from.perLabel)}</small> : null}</>;
  }
  if (!head.from) return head.quoteOnly ? <>On request</> : offer.rates.length || offer.plans.some((plan) => plan.kind === "usage") ? <>Pay for use</> : head.free ? <>Free</> : <span className="unknown">Not published</span>;
  return <><strong>{money(head.from.amount, offer.currency)}</strong><small>{perWords(head.from.per, head.from.perLabel)}{head.from.yearly ? ", billed yearly" : ""}</small></>;
}

export function UnitPrices({ offer, metric, limit, divide = 1 }: { offer: Offer; metric: string; limit?: number; divide?: number }) {
  const { rows, more } = unitPrices(offer, metric, limit);
  if (!rows.length) return <span className="unknown">Not published</span>;
  const show = (value: number) => (metric === "payment_percent" ? `${value}%` : money(value / divide, offer.currency));
  return <ul>{rows.map((row) => <li key={row.item ?? ""}><strong>{show(row.low)}{row.high !== row.low ? `–${show(row.high)}` : ""}</strong>{row.item ? <small>{row.item}</small> : row.derived ? <small>{row.derived}</small> : null}</li>)}{more ? <li className="count">and {more} more</li> : null}</ul>;
}

/** "From $4 per 1,000 searches", and the cheapest subscription beside it. */
function meterWords(offer: Offer, category?: string | null) {
  const head = headline(offer, leadOf(category));
  if (!head.use) return null;
  const { amount, unit } = meterParts(head.use, offer.currency);
  return { amount, unit, plans: head.from ? `Plans from ${money(head.from.amount, offer.currency)} ${perWords(head.from.per, head.from.perLabel)}` : null };
}

/** Only what the calculator needs travels to the browser. */
export const boardTool = (tool: { id: number; name: string; slug: string | null; domain: string | null }, pricing: VendorPricing | undefined, category?: string | null): BoardTool => ({
  id: tool.id, name: tool.name, slug: tool.slug, domain: tool.domain, status: pricing?.status ?? null, url: pricing?.url ?? null, use: pricing ? meterWords(pricing.offer, category) : null,
  offer: pricing && (pricing.offer.plans.length || pricing.offer.rates.length) ? {
    currency: pricing.offer.currency,
    plans: pricing.offer.plans.map((plan) => ({ ...plan, highlights: [], quote: "" })),
    rates: pricing.offer.rates.filter((rate) => rate.price !== null).map((rate) => ({ ...rate, quote: "" })),
  } : null,
});

const planPrice = (plan: Plan, offer: Offer, category: string | null) => {
  const { currency } = offer;
  if (plan.kind === "free") return <strong>{money(0, currency)}</strong>;
  if (plan.kind === "custom") return <strong>On request</strong>;
  if (plan.kind === "usage") {
    const use = meterRate(offer, leadOf(category), plan.product), parts = use && meterParts(use, currency);
    return parts ? <><strong>{parts.amount}</strong><small>{parts.unit}</small></> : <strong>Pay for use</strong>;
  }
  const main = plan.monthly ?? plan.yearly!;
  return <><strong>{plan.startingAt ? "From " : ""}{money(main, currency)}</strong><small>{perWords(plan.per, plan.perLabel)}{plan.monthly === null ? ", billed yearly" : ""}</small>
    {plan.monthly !== null && plan.yearly !== null && plan.yearly < plan.monthly ? <small>{money(plan.yearly, currency)} billed yearly</small> : null}
    {plan.minimum ? <small>{plan.floor ? "" : `Minimum ${compact(plan.minimum)}`}</small> : null}</>;
};
const ratePrinted = (rate: Rate, currency: string) => {
  const metric = metricById(rate.metric);
  if (rate.metric === "payment_percent") return `${rate.amount}%`;
  if (rate.price !== null && metric) { const { price, unit } = quoted(metric, rate.price); return `${money(price, currency)} ${unit}`; }
  const unit = rate.unit === "none" ? "" : ` ${rate.unit.toUpperCase().replace(/^(SECOND|MINUTE|HOUR)$/, (word) => word.toLowerCase())}`;
  return `${money(rate.amount, currency)}${rate.quantity === 1 ? (unit ? ` per${unit}` : "") : ` per ${compact(rate.quantity)}${unit}`}${rate.interval === "month" ? " a month" : rate.interval === "year" ? " a year" : ""}`;
};

const PLANS = 8, RATES = 10, STEPS = 4;
/** A tool's published prices, on its own page. */
export function PricingSection({ name, pricing, category, compareHref, categoryLabel }: { name: string; pricing: VendorPricing; category: string | null; compareHref: string | null; categoryLabel: string | null }) {
  const { offer, status, url, checked } = pricing;
  if (status === "none" || status === "blocked") return null;
  // One product at a time, in the order of the page. Most tools have one and need no heading.
  const products = [...new Set(offer.plans.map((plan) => plan.product))], rates = offer.rates.filter((rate) => rate.metric !== "other" || rate.main), foreign = offer.currency !== "USD";
  const cards = offer.plans.reduce<Plan[][]>((list, plan) => { const card = list.find(([first]) => first.name === plan.name && first.product === plan.product && first.kind === "paid" && plan.kind === "paid"); if (card) card.push(plan); else list.push([plan]); return list; }, []);
  const plans = cards.slice(0, PLANS), more = cards.length - plans.length;
  const rateRow = (rate: Rate, index: number) => <tr key={index}><th scope="row">{rate.label}{rate.item && rate.item !== rate.label ? <small>{rate.item}</small> : null}</th><td><strong>{ratePrinted(rate, offer.currency)}</strong>{rate.derived ? <small>{rate.derived}</small> : null}</td><td>{rate.over ? `Above ${compact(rate.over)}` : ""}{rate.over && rate.plan ? ", " : ""}{rate.plan ? `${rate.plan} plan` : ""}</td></tr>;
  const head = <thead><tr><th scope="col">Charged for</th><th scope="col">Price</th><th scope="col">Applies to</th></tr></thead>;
  return (
    <section className="block pricing" id="pricing">
      <div className="block-head"><h2>{name} pricing</h2>{compareHref && categoryLabel ? <Link className="more" href={compareHref}>Compare {categoryLabel.toLowerCase()} prices</Link> : null}</div>
      <p className="lede">Copied from <a href={url!} target="_blank" rel="noopener noreferrer nofollow">{name}’s pricing page</a> on {day(checked)}.{foreign ? ` Printed in ${offer.currency}; prices can differ by country.` : ""} {status === "contact" ? "It names its plans but not their prices." : ""}</p>
      {plans.length ? <ul className="plans">{plans.map(([plan, ...steps], index) => (
        <li key={index}>
          <h3>{products.length > 1 && plan.product && plan.product !== plan.name ? <small>{plan.product}</small> : null}{plan.name}</h3>
          <p className="price">{planPrice(plan, offer, category)}</p>
          <ul>{plan.included.slice(0, 5).map((item, at) => <li key={at}>{includes(item)}{item.item && !includes(item).toLowerCase().includes(item.item.toLowerCase()) ? <small> {item.item}</small> : null}</li>)}
            {steps.slice(0, STEPS).map((step, at) => { const size = step.included.find((item) => item.quantity !== null && !plan.included.some((have) => have.metric === item.metric && have.quantity === item.quantity)); return <li key={`step-${at}`}>{size ? includes(size) : step.name}: {money(step.monthly ?? step.yearly!, offer.currency)}</li>; })}
            {steps.length > STEPS ? <li>{steps.length - STEPS} larger {steps.length - STEPS === 1 ? "size" : "sizes"}</li> : null}
            {!steps.length && plan.included.length < 3 ? plan.highlights.map((text) => <li key={text}>{text}</li>) : null}</ul>
        </li>
      ))}</ul> : null}
      {more > 0 ? <p className="caveat">{more} more {more === 1 ? "plan" : "plans"} on <a href={url!} target="_blank" rel="noopener noreferrer nofollow">the pricing page</a>.</p> : null}
      {rates.length ? <>
        <h3 className="rates-title">Usage prices</h3>
        <div className="scroll"><table className="ledger stack rates">{head}<tbody>{rates.slice(0, RATES).map(rateRow)}</tbody></table></div>
        {rates.length > RATES ? <details className="more-vendors"><summary><span className="when-closed">Show all {rates.length} usage prices</span><span className="when-open">Show only the first {RATES}</span></summary><table className="ledger stack rates">{head}<tbody>{rates.slice(RATES).map(rateRow)}</tbody></table></details> : null}
      </> : null}
    </section>
  );
}
