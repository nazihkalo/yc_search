import { itemMatches } from "./items";
import { metricById } from "./metrics";
import { samePlan, type Offer, type Plan, type Rate } from "./normalize";

// What a tool would cost for a given amount of use, from its published prices
// alone. Runs in the browser. A plan is only priced when every need is covered by
// an allowance, a rate or the plan's own unit; anything else is said, not guessed.

/** Metric id to amount a month: { seats: 10, emails: 100000 }. */
export type Need = Record<string, number>;
export type EstimateOptions = { billing: "monthly" | "yearly"; free: boolean; /** Only this model or machine, as itemMatches reads it: "claude", "claude/opus-5.6", "h100". */ item?: string };
/** Priced by which model or machine is picked, so one has to be chosen, and the same one throughout. */
export const CHOSEN = new Set(["input_tokens", "output_tokens", "cached_input_tokens", "gpu_hours"]);
const TOKENS = new Set(["input_tokens", "output_tokens", "cached_input_tokens"]);
export type Line = { label: string; amount: number; /** The model or machine this is the price of, and what is counted. */ item?: { name: string; of: string } };
export type Priced = { plan: string; product: string | null; cost: number; lines: Line[]; notes: string[]; url: string; /** The price may not cover all that was asked for: the page counts something else, or does not say. */ loose: boolean };
export type Estimate = { best: Priced | null; /** Why there is no figure. */ gap: "quote" | "need" | "unit" | "use" | "none" | null; missing: string[] };

const count = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 0 });
const base = (plan: Plan, billing: EstimateOptions["billing"]) => (billing === "yearly" ? plan.yearly ?? plan.monthly : plan.monthly ?? plan.yearly);

/** The price steps a plan charges for one metric: its own rate before a general one, the main rate before a side one. */
export function ratesFor(rates: Rate[], metric: string, plan: string | null): Rate[] {
  const usable = rates.filter((rate) => rate.metric === metric && rate.price !== null && (rate.plan === null || plan !== null && samePlan(rate.plan, plan)));
  const own = usable.filter((rate) => rate.plan !== null), pool = own.length ? own : usable;
  const lead = pool.find((rate) => rate.main) ?? pool[0];
  if (!lead) return [];
  const steps = new Map<number, Rate>();
  for (const rate of pool) if (rate.item === lead.item && rate.label === lead.label && rate.product === lead.product && !steps.has(rate.over ?? 0)) steps.set(rate.over ?? 0, rate);
  return [...steps.values()].sort((a, b) => (a.over ?? 0) - (b.over ?? 0));
}

/** Volume steps: each unit is charged at the step it falls in. Units below the first step are part of the plan. */
export function stepped(steps: Rate[], quantity: number, included: number, per: number) {
  return steps.reduce((sum, step, index) => {
    const from = Math.max(step.over ?? 0, included), to = Math.min(quantity, steps[index + 1]?.over ?? Infinity);
    return to > from ? sum + ((to - from) / per) * step.price! : sum;
  }, 0);
}

function pricePlan(plan: Plan, rates: Rate[], need: Need, options: EstimateOptions): { priced: Priced | null; missing: string[]; unit?: string } {
  const price = plan.kind === "usage" ? 0 : base(plan, options.billing), missing: string[] = [], lines: Line[] = [], notes: string[] = [];
  if (price === null) return { priced: null, missing };
  let used = 0, fee = price, loose = false;
  // A plan paid by use has no price of its own: its rates below are the price.
  if (plan.kind !== "usage" && plan.per !== "account" && plan.per !== "other") {
    const wanted = need[plan.per] ?? 0;
    // Priced by something nobody entered: one host is no answer to "ten users".
    if (!wanted && plan.per !== "seats") return { priced: null, missing, unit: plan.per };
    if (plan.maximum !== null && wanted > plan.maximum) return { priced: null, missing: [plan.per] };
    const units = Math.max(wanted, plan.minimum ?? 1);
    fee = price * units;
    const noun = metricById(plan.per)?.noun ?? plan.per;
    lines.push({ label: `${count(units)} ${units === 1 ? noun.replace(/s$/, "") : noun}`, amount: fee });
    if (plan.minimum && plan.minimum > wanted) notes.push(`Minimum ${count(plan.minimum)} ${noun}`);
  } else if (price > 0) {
    lines.push({ label: plan.floor ? "Monthly minimum" : `${plan.name} plan`, amount: price });
    if (plan.per === "other") { notes.push(`Priced ${plan.perLabel?.toLowerCase() ?? "by another unit"}; one counted`); loose = true; }
  }
  for (const [id, quantity] of Object.entries(need)) {
    if (!(quantity > 0) || id === plan.per && plan.kind !== "usage") continue;
    const metric = metricById(id);
    if (!metric) continue;
    // "Unlimited" on a plan paid by use means no cap, not free of charge.
    const included = plan.included.filter((item) => item.metric === id && (item.quantity !== null || plan.kind !== "usage" || id === "seats"));
    // "Up to 5,000 contacts" beside "unlimited stored contacts": the limit is what the price is for.
    const whole = included.filter((item) => !item.item), named = whole.length ? whole : included;
    const limits = named.some((item) => item.quantity !== null) ? named.filter((item) => item.quantity !== null) : named;
    // Of two limits on a free plan, the larger is how far it goes; the other is the size the page opens with.
    const allowance = plan.kind === "free" ? limits.reduce<typeof limits[number] | undefined>((most, item) => (!most || (item.quantity ?? Infinity) > (most.quantity ?? Infinity) ? item : most), undefined) : limits[0];
    if (allowance && (allowance.quantity === null || quantity <= allowance.quantity)) continue;
    const steps = ratesFor(rates, id, plan.kind === "usage" && !plan.name ? null : plan.name);
    // A free plan stops at its allowance.
    if (plan.kind !== "free" && steps.length) {
      // A fee of 2.9 is 2.9 for every 100 taken. The fixed part needs a number of payments, which nobody asked for.
      const cost = stepped(steps, quantity, allowance?.quantity ?? 0, id === "payment_percent" ? 100 : metric.per);
      if (id === "payment_percent" && ratesFor(rates, "payment_fixed", plan.name).length) notes.push("Plus a fixed fee per payment");
      used += cost;
      lines.push({ label: allowance?.quantity ? `${count(quantity - allowance.quantity)} extra ${metric.noun}` : `${count(quantity)} ${metric.noun}${steps[0].item ? ` (${steps[0].item})` : ""}`, amount: cost, ...(steps[0].item && CHOSEN.has(id) ? { item: { name: steps[0].item, of: metric.noun } } : {}) });
      if (steps[0].derived) notes.push(`${metric.label} priced from credits: ${steps[0].derived}`);
    } else if (id === "seats" && !allowance) {
      if (plan.per !== "seats" && plan.kind !== "usage" && quantity > 1) { notes.push("Does not say how many users this covers"); loose = true; }
    } else missing.push(id);
  }
  // A plan sized by contacts or active users says so, or its price looks like it covers everybody.
  if (plan.kind === "paid" && plan.per === "account") for (const id of ["contacts", "mau"]) {
    const size = need[id] ? null : plan.included.find((item) => item.metric === id && item.quantity !== null)?.quantity;
    if (size) notes.push(`Covers ${count(size)} ${metricById(id)!.noun}`);
    // Priced by the size of a list, so a number of emails alone does not settle it.
    if (size && id === "contacts" && need.emails) loose = true;
  }
  // With nothing charged and nothing included, "$0" would only mean the page says nothing about this use.
  if (plan.kind === "usage" && !lines.length) return { priced: null, missing: Object.keys(need) };
  if (missing.length) return { priced: null, missing };
  const cost = plan.floor ? Math.max(fee, used) : fee + used;
  if (plan.kind !== "free" && options.billing === "monthly" && plan.monthly === null && plan.yearly !== null) notes.push("Price with yearly billing");
  if (options.billing === "yearly" && plan.kind === "paid" && plan.yearly === null) notes.push("No yearly price published");
  if (plan.startingAt) notes.push("Published as a starting price");
  return { priced: { plan: plan.name, product: plan.product, cost, lines, notes, url: plan.url, loose }, missing };
}

const payAsYouGo = (url: string): Plan => ({ product: null, name: "Pay as you go", kind: "usage", per: "account", perLabel: null, monthly: null, yearly: null, startingAt: false, minimum: null, maximum: null, floor: false, included: [], highlights: [], quote: "", url });

export type UseRate = { metric: string; /** For the metric's standard quantity. */ price: number; /** Other models, products or tiers cost more. */ from: boolean };
/** The price for use a tool is known by: the measure asked for, else the first on its page. */
export function meterRate(offer: Offer, prefer: string[] = [], product: string | null = null): UseRate | null {
  const usable = offer.rates.filter((rate) => rate.price && rate.main && !["seats", "payment_fixed", "other"].includes(rate.metric) && (product === null || rate.product === null || rate.product === product)
    // A cut of payments is the price of a payment processor. Elsewhere it is a fee on topping up. A credit worth next to nothing says nothing.
    && (rate.metric !== "payment_percent" || prefer.includes("payment_percent")) && (rate.metric !== "credits" || rate.price >= 0.001));
  // What a subscription charges beyond its allowance is not a price anybody starts at.
  const open = usable.filter((rate) => !offer.plans.some((plan) => plan.kind === "paid" && rate.plan !== null && samePlan(plan.name, rate.plan)));
  const metric = prefer.find((id) => open.some((rate) => rate.metric === id)) ?? (open.find((rate) => rate.derived) ? open.find((rate) => rate.metric !== "credits") : open[0])?.metric;
  const lead = open.find((rate) => rate.metric === metric);
  if (!lead) return null;
  // "From" spans the models, machines or tiers of one charge, not different charges in the same unit.
  const alike = open.filter((rate) => rate.metric === metric && (CHOSEN.has(rate.metric) || rate.product === lead.product && rate.label === lead.label));
  const first = alike.filter((rate) => !rate.over), prices = (first.length ? first : alike).map((rate) => rate.price!);
  return { metric: lead.metric, price: Math.min(...prices), from: Math.max(...prices) > Math.min(...prices) };
}
/** Anybody can sign up and pay only for what they use. Subscriptions beside that are for larger customers. */
export function paidByUse(offer: Offer): boolean {
  const paid = offer.plans.filter((plan) => plan.kind === "paid"), fee = offer.rates[0];
  // A payment processor lives on its fee, whatever its add-ons cost a month.
  if (fee?.metric === "payment_percent") return paid.every((plan) => plan.product !== null && plan.product !== fee.product);
  if (!meterRate(offer)) return false;
  if (!paid.length) return true;
  // Pay as you go for everything it sells, beside subscriptions to single products.
  if (paid.every((plan) => plan.product !== null) && offer.plans.some((plan) => plan.kind === "usage" && plan.product === null && /pay.as.you.go/i.test(plan.name))) return true;
  // Listed before the first subscription, it is the way in. After it, it is a side product.
  return offer.plans.findIndex((plan) => plan.kind === "usage") >= 0 && offer.plans.findIndex((plan) => plan.kind === "usage") < offer.plans.indexOf(paid[0]);
}

/** The cheapest published way to buy this much. */
export function estimate(offer: Offer, need: Need, options: EstimateOptions): Estimate {
  const wanted = Object.fromEntries(Object.entries(need).filter(([, quantity]) => quantity > 0));
  // A number of users says nothing about which product is wanted, so only the vendor's first one is priced by it.
  const main = offer.plans.find((plan) => plan.kind === "paid" || plan.kind === "usage"), byUse = Object.keys(wanted).some((id) => id !== "seats");
  const plans = offer.plans.filter((plan) => plan.kind !== "custom" && (options.free || plan.kind !== "free") && (byUse || !main || plan.product === main.product || plan.product === null));
  // Rates that belong to no plan can be bought on their own, unless every way in is a paid plan.
  const bare: Plan[] = offer.rates.length && !offer.plans.some((plan) => plan.kind === "paid" || plan.kind === "usage")
    ? [payAsYouGo(offer.rates[0].url)] : [];
  // API prices beside subscriptions are bought on their own: they name no plan and belong to another product, or are for tokens.
  const paid = offer.plans.filter((plan) => plan.kind === "paid" || plan.kind === "usage");
  const alone = offer.rates.filter((rate) => rate.plan === null && !rate.over && !rate.derived && (TOKENS.has(rate.metric) || rate.product !== null && !paid.some((plan) => plan.product === null || plan.product === rate.product)));
  // A tool sold by use sells every rate that belongs to none of its plans that way, including one of a tier its plan list leaves out.
  // Where a pay-as-you-go plan states its own price for something, a loose one is a surcharge or an old version.
  const stated = new Set(offer.rates.filter((rate) => offer.plans.some((plan) => plan.kind === "usage" && rate.plan !== null && samePlan(plan.name, rate.plan))).map((rate) => rate.metric));
  const open = bare.length || !paidByUse(offer) ? [] : offer.rates.filter((rate) => !stated.has(rate.metric)).filter((rate) => rate.plan === null || !offer.plans.some((plan) => samePlan(plan.name, rate.plan!))).map((rate) => ({ ...rate, plan: null }));
  // The first fee on a payment processor's page is the one for taking a payment; the others are for add-ons.
  const fee = offer.rates.find((rate) => rate.metric === "payment_percent");
  const picks = Object.keys(wanted).filter((id) => CHOSEN.has(id));
  const tried = [
    ...[...plans, ...bare].map((plan) => ({ plan, rates: offer.rates.filter((rate) => plan.product === null || rate.product === null || rate.product === plan.product) })),
    ...(bare.length || !alone.length ? [] : [{ plan: payAsYouGo(alone[0].url), rates: alone }]),
    ...(open.length ? [{ plan: payAsYouGo(open[0].url), rates: open }] : []),
  ].flatMap(({ plan, rates: all }): ReturnType<typeof pricePlan>[] => {
    const rates = all.filter((rate) => rate.metric !== "payment_percent" || rate.product === fee?.product);
    if (!picks.length) return [pricePlan(plan, rates, wanted, options)];
    // One try for each model or machine, with its own prices only.
    const items = [...new Set(rates.filter((rate) => picks.includes(rate.metric) && (!options.item || itemMatches(rate, options.item))).map((rate) => rate.item))];
    if (!items.length) return options.item ? [{ priced: null, missing: picks }] : [pricePlan(plan, rates, wanted, options)];
    return items.map((item) => pricePlan(plan, rates.filter((rate) => !CHOSEN.has(rate.metric) || rate.item === item), wanted, options));
  });
  const best = tried.flatMap((item) => (item.priced ? [item.priced] : [])).sort((a, b) => Number(a.loose) - Number(b.loose) || a.cost - b.cost)[0] ?? null;
  // A number of users says nothing about a bill that depends on use, and a flat plan for large customers is no answer to it.
  const perUser = best && offer.plans.some((plan) => plan.name === best.plan && plan.per === "seats");
  if (!byUse && !perUser && paidByUse(offer)) return { best: null, missing: [], gap: "use" };
  if (best) return { best, gap: null, missing: [] };
  const unit = tried.find((item) => item.unit)?.unit;
  if (unit) return { best: null, missing: [unit], gap: "unit" };
  const closest = tried.map((item) => item.missing).filter((item) => item.length).sort((a, b) => a.length - b.length)[0] ?? [];
  return { best: null, missing: closest, gap: closest.length ? "need" : offer.plans.some((plan) => plan.kind === "custom") ? "quote" : "none" };
}

/** Metrics a set of tools can be compared on: priced or included by at least `minimum` of them, the most shared first. */
export function sharedMetrics(offers: Offer[], minimum = 2): string[] {
  const seen = new Map<string, number>();
  for (const offer of offers) {
    const own = new Set([...offer.plans.flatMap((plan) => [plan.per, ...plan.included.map((item) => item.metric)]), ...offer.rates.filter((rate) => rate.price !== null).map((rate) => rate.metric)]);
    for (const id of own) if (metricById(id)?.usual) seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  return [...seen].filter(([, tools]) => tools >= minimum).sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export type Headline = {
  /** Price for use, for a tool bought that way. */ use: UseRate | null;
  /** Lowest paid plan. */ from: { amount: number; per: string; perLabel: string | null; yearly: boolean; plan: string } | null;
  free: boolean; quoteOnly: boolean; /** Ways it charges, in words. */ models: string[];
};
/** One line about a vendor's prices, for lists. */
export function headline(offer: Offer, prefer: string[] = []): Headline {
  const paid = offer.plans.filter((plan) => plan.kind === "paid" && (plan.monthly || plan.yearly));
  // The first product on the page is the main one; its cheapest plan is what people mean by "starts at".
  const main = paid.filter((plan) => plan.product === paid[0].product && plan.url === paid[0].url);
  const byUse = paidByUse(offer);
  // A processor's monthly add-ons are no way to start with it.
  const cheapest = byUse && offer.rates[0]?.metric === "payment_percent" ? undefined : [...main].sort((a, b) => (a.monthly ?? a.yearly)! - (b.monthly ?? b.yearly)!)[0];
  const pers = new Set(paid.map((plan) => plan.per)), models: string[] = [];
  if (pers.has("seats")) models.push("Per user");
  if (pers.has("account")) models.push("Flat plans");
  for (const id of pers) if (id !== "seats" && id !== "account") models.push(id === "other" ? "Per unit" : `Per ${metricById(id)?.noun.replace(/s$/, "") ?? "unit"}`);
  if (offer.rates.some((rate) => rate.metric === "credits") || offer.plans.some((plan) => plan.included.some((item) => item.metric === "credits"))) models.push("Credits");
  if (offer.rates.some((rate) => rate.metric !== "credits" && rate.metric !== "seats" && !rate.derived)) models.push("Usage");
  return { use: byUse ? meterRate(offer, prefer) : null, from: cheapest ? { amount: (cheapest.monthly ?? cheapest.yearly)!, per: cheapest.per, perLabel: cheapest.perLabel, yearly: cheapest.monthly === null, plan: cheapest.name } : null,
    free: offer.plans.some((plan) => plan.kind === "free"), quoteOnly: !paid.length && !offer.rates.length && offer.plans.some((plan) => plan.kind === "custom"), models: [...new Set(models)] };
}
