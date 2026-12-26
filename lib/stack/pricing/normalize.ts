import { statesNumber, type RawExtraction, type RawPlan, type RawRate } from "./extract";
import { metricById, UNIT_FACTORS } from "./metrics";

// Turns copied prices into comparable ones: plan prices per month, and rates per
// each metric's standard quantity. Plain arithmetic on checked numbers. A figure
// that cannot be converted with certainty keeps its printed form and no
// comparable price, so it is shown but never ranked.

/** Raised when a rule here changes; stored extractions are then normalized again without a new read. */
export const NORMALIZER_VERSION = 12;

export type Included = { metric: string; item: string | null; /** null means unlimited. */ quantity: number | null };
export type Plan = {
  product: string | null; name: string; kind: RawPlan["kind"];
  /** What the price is multiplied by: "account", a metric id, or "other". */
  per: string; perLabel: string | null;
  /** Price a month for one unit, paid monthly. */ monthly: number | null;
  /** Price a month for one unit, paid a year ahead. */ yearly: number | null;
  startingAt: boolean; minimum: number | null; maximum: number | null; /** The price is a floor that use counts towards. */ floor: boolean; included: Included[]; highlights: string[]; quote: string; url: string;
};
export type Rate = {
  product: string | null; plan: string | null; metric: string; label: string; item: string | null;
  /** Price for the metric's standard quantity, or null when it cannot be compared. */ price: number | null;
  /** As printed: this amount buys this many of the unit. */ amount: number; quantity: number; unit: string; interval: RawRate["interval"];
  /** Applies beyond this many units. */ over: number | null;
  /** The usual price for this metric, not a side feature's. */ main: boolean;
  /** How a price in credits was worked out; null for a printed price. */ derived: string | null; quote: string; url: string;
};
export type Offer = { currency: string; plans: Plan[]; rates: Rate[] };

const round = (value: number) => Number(value.toPrecision(10));
const MONTHS = { month: 1, year: 12, week: 12 / 52, day: 12 / 365 } as const;

// A converted price outside these is a misread unit ("per 1K" for "per 1M"), not a bargain.
const RANGE: Record<string, [number, number]> = {
  seats: [0.2, 5000], input_tokens: [0.001, 400], cached_input_tokens: [0.0005, 200], output_tokens: [0.005, 1000], embedding_tokens: [0.001, 20],
  emails: [0.01, 60], sms: [0.0005, 1.5], call_minutes: [0.0005, 5], audio_minutes: [0.00005, 5], characters: [0.0005, 5], images: [0.0002, 5],
  mau: [0.05, 500], contacts: [0.05, 1000], log_gb: [0.001, 60], storage_gb: [0.001, 60], transfer_gb: [0.001, 5], events: [0.01, 5000], gpu_hours: [0.02, 200], cpu_hours: [0.001, 10], memory_gb_hours: [0.0002, 2],
  payment_percent: [0.01, 20], payment_fixed: [0.001, 40], errors: [0.0005, 10], spans: [0.02, 100], traces: [0.001, 200], requests: [0.001, 2e6], searches: [0.01, 200], pages: [0.01, 2000],
};

export function planPrices(plan: Pick<RawPlan, "prices">): { monthly: number | null; yearly: number | null } {
  let monthly: number | null = null, yearly: number | null = null;
  const loose: number[] = [];
  // "$33/mo" beside "$390 billed annually" is what a month costs when paying for the year.
  const total = plan.prices.find((price) => price.interval === "year" && /bill|annual|year/i.test(price.quote));
  const ofYear = (price: RawPlan["prices"][number]) => total !== undefined && price.interval === "month" && Math.abs(total.amount / 12 - price.amount) <= 0.51 && Math.abs(total.amount / 12 - price.amount) < price.amount * 0.05 && !/month-to-month|billed monthly|paid monthly|monthly billing/i.test(price.quote);
  for (const price of plan.prices) {
    if (ofYear(price)) continue;
    if (price.interval === "once") continue;
    const amount = price.amount / MONTHS[price.interval];
    if (price.interval === "year" || price.billed === "yearly") yearly = Math.min(yearly ?? Infinity, amount);
    else if (price.billed === "monthly") monthly = Math.min(monthly ?? Infinity, amount);
    else loose.push(amount);
  }
  // With nothing said about billing, a lone price is what a month costs.
  if (loose.length && monthly === null) monthly = Math.max(...loose);
  // Paying yearly never costs more. Where it seems to, a year's total was read as a month's price.
  if (monthly && yearly && yearly > monthly * 1.001) yearly = yearly / 12 <= monthly && yearly / 12 >= monthly / 2 ? yearly / 12 : null;
  return { monthly: monthly === null ? null : round(monthly), yearly: yearly === null ? null : round(yearly) };
}

/** How many of the metric's own units one printed unit is, or null when they do not measure the same thing. */
function factor(metric: string, sizeUnit: string) {
  if (sizeUnit === "none") return 1;
  return UNIT_FACTORS[sizeUnit]?.[metric] ?? null;
}

export function ratePrice(rate: Pick<RawRate, "metric" | "amount" | "quantity" | "size_unit" | "interval" | "quote" | "label" | "item"> & { product?: string | null }): number | null {
  const metric = metricById(rate.metric);
  if (!metric || !(rate.quantity > 0) || !metric.words.test(`${rate.quote} ${rate.label} ${rate.item ?? ""} ${rate.product ?? ""}`)) return null;
  const size = factor(metric.id, rate.size_unit);
  if (size === null) return null;
  if (rate.interval === "year" && !metric.monthly) return null;
  // Storage billed by the hour is held for a whole month.
  const hours = metric.id === "storage_gb" && /g(i)?b[\s-]?(\/\s?|per\s)?h(ou)?rs?\b/i.test(rate.quote) ? 730 : 1;
  const price = round((rate.amount / (rate.quantity * size)) * metric.per * hours / (rate.interval === "year" ? 12 : 1));
  const range = RANGE[metric.id];
  return range && (price < range[0] || price > range[1]) ? null : price;
}

const same = (value: string | null) => (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const AMOUNT = String.raw`\$?(\d[\d,.]*)\s?(k|m|b|thousand|million|billion)?`;
const BAND = new RegExp(String.raw`^(?:(first|up to|next|over|above|>|≥|<|<=|≤)\s*)?${AMOUNT}(?:\s*(?:-|–|—|to)\s*${AMOUNT}|(\s*\+))?(?:\s+[a-z ]{1,24})?$`, "i");
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };
/** Where a volume band starts: "50k - 100k" is 50,000 and "first 50k" is 0. Null when the words are no band. */
export function bandStart(text: string | null): number | null {
  const match = text?.trim().match(BAND);
  if (!match || !(match[1] || match[4] || match[6])) return null;
  if (match[1] && /first|up to|<|≤/i.test(match[1])) return 0;
  // "Next 50k" depends on the band before it.
  if (match[1] && /next/i.test(match[1])) return null;
  return Number(match[2].replace(/,/g, "")) * (match[3] || match[5] ? SCALE[(match[3] ?? (match[4] ? match[5] : "")).toLowerCase()] ?? 1 : 1);
}
/** "Pro" and "Pro plan" are one plan; "Pro" and "Pro Plus" are not. */
export const samePlan = (a: string, b: string) => same(a).replace(/plan$/, "") === same(b).replace(/plan$/, "");
/** "$49 from 5,000 contacts" is the price of that tier. $49 for each contact would be out of all proportion. */
function isTier(per: string, price: number | null, quote: string) {
  const metric = metricById(per);
  if (!metric || price === null || per === "employees") return false;
  // "Starts at $15,000 a year" with seats in the plan is the whole bill.
  if (per === "seats") return price > 600 && !/(per|\/)\s?(user|member|seat|agent|person|editor)/i.test(quote);
  const range = RANGE[per];
  return range ? price * metric.per > range[1] : metric.per > 1 && price >= 1;
}
const money = (value: number) => `$${Number(value.toPrecision(3))}`;
/** A call to a web search API is a search, whatever the page calls it, and is compared with other searches. */
const SEARCH_API = /^((web|ai|basic|advanced)\s)?search(\sapi)?$|\bserp\b/i;
const isSearch = (rate: { metric: string; product: string | null }, url: string) => {
  if (rate.metric !== "requests") return false;
  // "Tavily Search" on tavily.com is its search. "Vector Search" on a database's page is a query.
  const name = rate.product?.replace(/\([^)]*\)/g, "").trim() ?? "", [first, ...rest] = name.split(/\s+/);
  return SEARCH_API.test(name) || rest.length > 0 && new URL(url).hostname.split(".").includes(first.toLowerCase()) && SEARCH_API.test(rest.join(" "));
};

/** A plan sold at several volumes comes with every step's price. "Pro | $35/mo | 100,000" belongs to the step of 100,000 only. */
function ownPrices(plan: RawPlan, _: number, all: RawPlan[]): RawPlan {
  const steps = all.filter((other) => same(other.name) === same(plan.name) && same(other.product) === same(plan.product));
  if (plan.prices.length < 2 || steps.length < 2) return plan;
  // The volume is what differs from step to step; 10,000 runs in every one of them is not it.
  const sizes = plan.included.flatMap((item) => (item.quantity && !steps.every((step) => step.included.some((have) => have.metric === item.metric && have.quantity === item.quantity)) ? [item.quantity] : []));
  const own = plan.prices.filter((price) => sizes.some((size) => size !== price.amount && statesNumber(price.quote, size)));
  return own.length ? { ...plan, prices: own } : plan;
}

/** "+$48 for 4,000 credits": what more of something adds to a plan, not a plan. */
const isExtra = (plan: RawPlan) => plan.prices.length > 0 && plan.prices.every((price) => /^[^$€£]*\+\s?(?:US)?[$€£]\s?\d/.test(price.quote));
/** "$180/month, 10 editors" is one price for ten, however the seats were read. A price per seat says so. */
const isFlat = (plan: RawPlan) => plan.charged_per === "seats" && plan.prices.length > 0 && plan.prices.every((price) => price.interval === "month" && price.amount >= 100)
  && plan.included.some((item) => item.metric === "seats" && !item.item && (item.unlimited || (item.quantity ?? 0) > 1))
  && ![plan.charged_per_label ?? "", plan.quote, ...plan.prices.map((price) => price.quote)].some((words) => /(per|\/|each|a)\s?(user|member|seat|agent|person|editor|license)/i.test(words));

/** One offer from every pricing page of a vendor. The first page listed wins where two repeat each other. */
export function normalize(pages: { url: string; raw: RawExtraction }[]): Offer {
  const used = pages.filter((page) => page.raw.is_pricing_of_vendor && (page.raw.plans.length || page.raw.rates.length));
  const priced = used.find((page) => page.raw.plans.some((plan) => plan.prices.length) || page.raw.rates.length);
  const currency = priced?.raw.currency ?? "USD";
  const plans: Plan[] = [], rates: Rate[] = [], costs: { url: string; cost: RawExtraction["credit_costs"][number] }[] = [];
  for (const { url, raw } of used) {
    // Two currencies cannot be ranked against each other.
    if (raw.currency !== currency && (raw.rates.length || raw.plans.some((plan) => plan.prices.some((price) => price.amount > 0)))) continue;
    for (const printed of raw.plans.filter((plan) => !isExtra(plan)).map(ownPrices)) {
      const plan = isFlat(printed) ? { ...printed, charged_per: "account", charged_per_label: null } : printed;
      const { monthly, yearly } = planPrices(plan);
      // "Starts at $0" with a price for use is pay-as-you-go, not a subscription.
      const kind = plan.kind !== "paid" ? plan.kind : monthly === null && yearly === null ? "custom" : !monthly && !yearly ? "usage" : "paid";
      const next: Plan = { product: plan.product, name: plan.name.trim(), kind, per: plan.charged_per, perLabel: plan.charged_per_label, monthly: kind === "free" ? 0 : monthly, yearly: kind === "free" ? null : yearly, startingAt: plan.starting_at,
        minimum: plan.minimum_units && plan.minimum_units > 1 ? plan.minimum_units : null, maximum: plan.maximum_units && plan.maximum_units > 0 ? plan.maximum_units : null, floor: plan.minimum_spend, highlights: plan.highlights.slice(0, 3), quote: plan.prices[0]?.quote ?? plan.quote, url,
        included: plan.included.flatMap((item) => {
          const size = factor(item.metric, item.size_unit);
          return item.metric === "other" || size === null ? [] : [{ metric: item.metric, item: item.item, quantity: item.unlimited ? null : round(item.quantity! * size) }];
        }) };
      // Nobody sells a plan for cents a month: that is a fee for use, copied as a plan.
      if (kind === "paid" && (monthly ?? yearly)! < 0.5 && currency !== "other") continue;
      const twin = plans.find((other) => same(other.name) === same(next.name) && (same(other.product) === same(next.product) || other.monthly === next.monthly && other.yearly === next.yearly));
      // The same plan at another volume and price is a step of it, not a repeat.
      const step = twin && (twin.monthly !== next.monthly || twin.yearly !== next.yearly) && next.included.some((item) => item.quantity !== null && !plans.some((other) => same(other.name) === same(next.name) && other.included.some((have) => have.metric === item.metric && have.quantity === item.quantity)) && twin.included.some((have) => have.metric === item.metric && have.quantity !== null));
      if (!twin || step) plans.push(next);
      else if (!twin.included.length && next.included.length) twin.included = next.included;
      // The pricing page prints the price; often only the docs say how many users it covers.
      else if (twin.url !== url && same(twin.product) === same(next.product) && twin.monthly === next.monthly && twin.yearly === next.yearly && !twin.included.some((item) => item.metric === "seats" && (item.quantity !== null || !item.item))) twin.included.push(...next.included.filter((item) => item.metric === "seats" && item.quantity !== null));
    }
    for (const printed of raw.rates) {
      const metric = isSearch(printed, url) ? "searches" : printed.metric === "requests" && /\bfeature flags?\b/i.test(printed.product ?? "") ? "feature_flag_requests" : printed.metric;
      // "1,000,001 – 2,000,000" starts beyond 1,000,000.
      const rate = { ...printed, metric, over_quantity: printed.over_quantity && printed.over_quantity > 100 && printed.over_quantity % 10 === 1 ? printed.over_quantity - 1 : printed.over_quantity };
      // One rate printed for several commitments: the month-to-month price is the one anybody can buy.
      if (rate.billed === "yearly" && raw.rates.some((other) => other !== printed && other.billed !== "yearly" && other.metric === printed.metric && other.quantity === rate.quantity && same(other.item) === same(rate.item) && same(other.plan) === same(rate.plan) && other.over_quantity === rate.over_quantity && same(other.product) === same(rate.product))) continue;
      // An extra-seat price that repeats the plan's own seat price says nothing new.
      if (rate.metric === "seats" && raw.plans.some((plan) => plan.charged_per === "seats" && plan.prices.some((price) => price.amount === rate.amount))) continue;
      const band = rate.over_quantity ? null : bandStart(rate.item), item = bandStart(rate.item) === null ? rate.item : null;
      const next: Rate = { product: rate.product, plan: rate.plan, metric: metricById(rate.metric) ? rate.metric : "other", label: rate.label, item, price: ratePrice(rate),
        amount: rate.amount, quantity: rate.quantity, unit: rate.size_unit, interval: rate.interval, over: rate.over_quantity || band || null, main: rate.main, derived: null, quote: rate.quote, url };
      if (!rates.some((other) => other.metric === next.metric && other.amount === next.amount && other.quantity === next.quantity && same(other.item ?? other.label) === same(next.item ?? next.label) && same(other.plan) === same(next.plan) && other.over === next.over)) rates.push(next);
    }
    for (const cost of raw.credit_costs) costs.push({ url, cost });
  }
  // An allowance of requests on a search API is one of searches.
  if (rates.some((rate) => rate.metric === "searches") && !rates.some((rate) => rate.metric === "searches" && rate.plan !== null)) for (const plan of plans) {
    const calls = plan.included.find((item) => item.metric === "requests" && !item.item);
    if (calls && !plan.included.some((item) => item.metric === "searches")) plan.included.push({ ...calls, metric: "searches" });
  }
  for (const plan of plans) {
    if (plan.kind === "paid" && isTier(plan.per, plan.monthly ?? plan.yearly, plan.quote)) {
      const covers = plan.minimum ?? plan.maximum;
      if (covers && !plan.included.some((item) => item.metric === plan.per)) plan.included.push({ metric: plan.per, item: null, quantity: covers });
      Object.assign(plan, { per: "account", minimum: null, maximum: null });
    }
    // "Unlimited" beside a price for each unit means no cap, not no charge.
    plan.included = plan.included.filter((item) => item.quantity !== null || !rates.some((rate) => rate.metric === item.metric && rate.price !== null && (rate.plan === null || samePlan(rate.plan, plan.name))));
    // A flat price beside plans sold by the seat, with no word on users, is the plan for one person.
    if (plan.kind === "paid" && plan.per === "account" && !plan.included.some((item) => item.metric === "seats") && plans.some((other) => other !== plan && other.kind === "paid" && other.per === "seats" && same(other.product) === same(plan.product) && other.url === plan.url)) Object.assign(plan, { per: "seats", maximum: 1 });
  }
  // What an action priced in credits costs in money, at the printed credit price or the cheapest plan's.
  const printed = rates.filter((rate) => rate.metric === "credits" && rate.price !== null).sort((a, b) => a.price! - b.price!).at(-1);
  const bundle = plans.flatMap((plan) => { const credits = plan.included.find((item) => item.metric === "credits")?.quantity, price = plan.monthly ?? plan.yearly; return credits && price ? [{ plan, credits, price }] : []; }).sort((a, b) => a.price - b.price)[0];
  const credit = printed ? { price: printed.price!, why: `at ${money(printed.price!)} a credit` } : bundle ? { price: bundle.price / bundle.credits, why: `at the ${bundle.plan.name} plan’s ${money(bundle.price)} for ${bundle.credits.toLocaleString("en-US")} credits` } : null;
  if (credit) for (const { url, cost: printed } of costs) {
    const cost = isSearch({ metric: printed.metric, product: printed.action }, url) ? { ...printed, metric: "searches" } : printed;
    const amount = round(cost.credits * credit.price);
    const price = ratePrice({ metric: cost.metric, amount, quantity: cost.quantity, size_unit: cost.size_unit, interval: "none", quote: cost.quote, label: cost.action, item: cost.item });
    if (price === null || cost.metric === "credits" || rates.some((other) => other.metric === cost.metric && same(other.item ?? other.label) === same(cost.item ?? cost.action))) continue;
    rates.push({ product: null, plan: null, metric: cost.metric, label: cost.action, item: cost.item, price, amount, quantity: cost.quantity, unit: cost.size_unit, interval: "none", over: null, main: true, derived: `${cost.credits} ${cost.credits === 1 ? "credit" : "credits"}, ${credit.why}`, quote: cost.quote, url });
  }
  return { currency, plans, rates };
}

/** What a page of prices amounts to. Prices exist, only a sales contact does, or nothing does. */
export function offerStatus(offer: Offer): "public" | "contact" | "none" {
  if (offer.plans.some((plan) => plan.monthly || plan.yearly) || offer.rates.length) return "public";
  return offer.plans.some((plan) => plan.kind === "custom") ? "contact" : offer.plans.some((plan) => plan.kind === "free") ? "public" : "none";
}
/** The facts two reads are compared by. Wording may differ between reads without a price having changed. */
export const factsOf = (offer: Offer) => [
  offer.currency,
  ...offer.plans.filter((plan) => plan.kind !== "custom").map((plan) => `plan ${same(plan.product)} ${same(plan.name)} ${plan.per} ${plan.monthly ?? "-"} ${plan.yearly ?? "-"}`),
  ...offer.rates.filter((rate) => !rate.derived).map((rate) => `rate ${rate.metric} ${same(rate.item)} ${rate.price ?? `${rate.amount}/${rate.quantity}`}`),
].sort();
