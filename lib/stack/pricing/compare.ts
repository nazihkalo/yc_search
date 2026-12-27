import { CHOSEN, estimate, sharedMetrics, type EstimateOptions, type Need } from "./estimate";
import { itemMatches, makerRank, tagsOf } from "./items";
import { metricById, quoted } from "./metrics";
import type { Offer } from "./normalize";

// What a comparison starts from: the use a buyer in this category thinks in.

/** The measure that decides the price in a category, tried before the most shared one. */
const LEAD: Record<string, string[]> = {
  "foundational-llms": ["input_tokens", "output_tokens"], "model-serving-inference": ["input_tokens", "output_tokens"], "ai-gateways": ["input_tokens", "output_tokens"], neocloud: ["gpu_hours"], "wholesale-gpu-capacity": ["gpu_hours"],
  "vector-databases": ["storage_gb"], "messaging-infrastructure": ["emails"], "identity-providers": ["mau"], "product-analytics-cdp-event-infrastructure": ["events"], observability: ["log_gb"],
  "email-marketing": ["contacts"], payments: ["payment_percent"], "app-db": ["storage_gb"], "voice-ai-models-infrastructure": ["audio_minutes"], "search-research-ai": ["searches"], seo: ["searches"], llmops: ["traces"], workflows: ["runs"], "back-office": ["employees"],
};
/** The measures a category is known by, for choosing which of a tool's prices to lead with. */
export const leadOf = (category: string | null | undefined) => (category && LEAD[category]) || [];
export const OPTIONS: EstimateOptions = { billing: "monthly", free: false };

export const usual = (metric: string) => metricById(metric)?.usual ?? 1;

/** The amounts a calculator opens with: whichever first choice prices the most tools. */
export function startingNeed(offers: Offer[], category: string | null): Need {
  const lead = category ? LEAD[category] : undefined, shared = sharedMetrics(offers);
  // A category's own measure is used as soon as two tools can be priced by it, even if more would answer to a number of users.
  const own = lead ? Object.fromEntries(lead.map((id) => [id, usual(id)])) : null;
  if (own && priced(offers, own) >= 2) return own;
  const tries = [["seats"], ...shared.slice(0, 6).map((id) => [id])].map((ids) => Object.fromEntries(ids.map((id) => [id, usual(id)])));
  let best: Need = { seats: usual("seats") }, most = 0;
  for (const need of tries) { const count = priced(offers, need); if (count > most) { best = need; most = count; } }
  return best;
}

const priced = (offers: Offer[], need: Need, item?: string) => offers.filter((offer) => estimate(offer, need, { ...OPTIONS, item }).best).length;

/** What a list of tools can be priced by. One at a time: tools rarely share two, and asking for both would leave none. */
export type Measure = { id: string; label: string; /** A usual amount. */ need: Need };
/** Input and output tokens are bought together, so they are one choice. */
const TOKENS = ["input_tokens", "output_tokens"];
export const measureOf = (need: Need) => { const id = Object.keys(need).find((key) => key !== "seats") ?? "seats"; return TOKENS.includes(id) ? "tokens" : id; };

/** The measures at least a few of the tools can be priced by, the one in use first, then those that price the most. */
export function measuresFor(offers: Offer[], start: Need): Measure[] {
  const first = measureOf(start), ids = [...new Set([first, "seats", ...sharedMetrics(offers, 1).map((id) => (TOKENS.includes(id) ? "tokens" : id))])];
  return ids.filter((id) => id !== "cached_input_tokens" && (id === "tokens" || metricById(id)?.usual)).map((id) => {
    const need: Need = Object.fromEntries((id === "tokens" ? TOKENS : [id]).map((key) => [key, usual(key)]));
    return { id, label: id === "tokens" ? "Tokens" : metricById(id)!.label, need, tools: priced(offers, need) };
  }).filter((measure) => measure.id === first || measure.tools >= (offers.length > 6 ? 2 : 1))
    .sort((a, b) => Number(b.id === first) - Number(a.id === first) || b.tools - a.tools).map(({ id, label, need }) => ({ id, label, need }));
}

/** An amount from the address, cut down to one measure and a number of users. */
export function oneMeasure(need: Need): Need {
  const measure = measureOf(need), keep = measure === "tokens" ? TOKENS : [measure];
  return Object.fromEntries(Object.entries(need).filter(([id]) => id === "seats" || keep.includes(id)));
}

export type Choice = { id: string; label: string; tools: number };
export type ChoiceGroup = Choice & { models: Choice[] };
/** The models or machines these tools sell, by maker, with how many tools have a price for each. */
export function choicesFor(offers: Offer[], need: Need): ChoiceGroup[] {
  const picks = Object.keys(need).filter((id) => CHOSEN.has(id));
  if (!picks.length) return [];
  const groups = new Map<string, { label: string; models: Map<string, string> }>();
  for (const offer of offers) for (const rate of offer.rates) if (rate.price !== null && picks.includes(rate.metric)) for (const tag of tagsOf(rate, rate.metric === "gpu_hours")) {
    const group = groups.get(tag.group) ?? { label: tag.groupLabel, models: new Map<string, string>() };
    groups.set(tag.group, group);
    if (tag.key && !group.models.has(tag.key)) group.models.set(tag.key, tag.label);
  }
  const selling = (item: string) => { const some = offers.filter((offer) => offer.rates.some((rate) => picks.includes(rate.metric) && itemMatches(rate, item))); return priced(some, need, item); };
  const order = (a: Choice, b: Choice) => b.tools - a.tools || b.label.localeCompare(a.label, "en", { numeric: true });
  return [...groups].map(([id, { label, models }]) => ({
    id, label, tools: selling(id), models: [...models].map(([key, name]) => ({ id: `${id}/${key}`, label: name, tools: selling(`${id}/${key}`) })).filter((model) => model.tools).sort(order),
  })).filter((group) => group.tools).sort((a, b) => Number(a.id === "other") - Number(b.id === "other") || b.tools - a.tools || makerRank(a.id) - makerRank(b.id) || order(a, b));
}

/** Amounts to click on: smaller and larger than usual, or the ones people think in. */
const AMOUNTS: Record<string, number[]> = {
  seats: [1, 5, 10, 25, 50, 100, 500], employees: [5, 10, 25, 50, 100, 500], connections: [1, 5, 10, 25, 50], hosts: [1, 5, 10, 50, 100, 500],
  gpu_hours: [10, 100, 730, 5840], cpu_hours: [100, 730, 1460, 7300], compute_hours: [100, 730, 1460, 7300], memory_gb_hours: [730, 1460, 7300, 14_600],
};
export const amountsFor = (metric: string) => AMOUNTS[metric] ?? [0.1, 0.5, 1, 5, 10, 50].map((times) => usual(metric) * times);
/** What an amount means, where the number alone does not say. */
export const HINTS: Record<string, string> = {
  tokens: "1M tokens is about 750,000 words. Input is what you send, output is what the model writes.", gpu_hours: "One GPU running all month is 730 hours.", cpu_hours: "One CPU running all month is 730 hours.",
  compute_hours: "One machine running all month is 730 hours.", memory_gb_hours: "1 GB held all month is 730 GB-hours.", mau: "People who sign in at least once in the month.",
};

/** "users=10&emails=100000" read back into amounts. Anything else in the address is ignored. */
export function needFrom(params: Record<string, string | string[] | undefined>): Need | null {
  const need: Need = {};
  for (const [key, value] of Object.entries(params)) {
    const amount = Number(Array.isArray(value) ? value[0] : value);
    if (metricById(key)?.usual && Number.isFinite(amount) && amount > 0) need[key] = Math.min(Math.round(amount), 1e12);
  }
  return Object.keys(need).length ? need : null;
}

/** The unit a row or column of prices is stated in: per 1,000 requests when every one of them is a call that costs cents. */
export function sharedUnit(offers: Offer[], metric: string) {
  const wanted = metricById(metric)!, prices = offers.flatMap((offer) => unitPrices(offer, metric, Infinity).rows.map((row) => row.low));
  if (metric !== "requests" || !prices.length) return { unit: wanted.unit, divide: 1 };
  const lowest = Math.min(...prices), said = quoted(wanted, lowest);
  return { unit: said.unit, divide: Math.round(lowest / said.price) };
}

/** A tool's price for one metric, for a row of a table: the first step of its main rate, or a few when they differ by model or machine. */
export function unitPrices(offer: Offer, metric: string, limit = 4) {
  const rates = offer.rates.filter((rate) => rate.metric === metric && rate.price !== null), main = rates.some((rate) => rate.main) ? rates.filter((rate) => rate.main) : rates;
  const rows = new Map<string, { item: string | null; low: number; high: number; derived: string | null }>();
  for (const rate of main) {
    const key = rate.item ?? "", row = rows.get(key);
    if (row) { row.low = Math.min(row.low, rate.price!); row.high = Math.max(row.high, rate.price!); } else rows.set(key, { item: rate.item, low: rate.price!, high: rate.price!, derived: rate.derived });
  }
  return { rows: [...rows.values()].slice(0, limit), more: Math.max(0, rows.size - limit) };
}
