import { estimate, sharedMetrics, type EstimateOptions, type Need } from "./estimate";
import { metricById, quoted } from "./metrics";
import type { Offer } from "./normalize";

// What a comparison starts from: the use a buyer in this category thinks in.

/** The measure that decides the price in a category, tried before the most shared one. */
const LEAD: Record<string, string[]> = {
  "foundational-llms": ["input_tokens", "output_tokens"], "model-serving-inference": ["input_tokens", "output_tokens"], neocloud: ["gpu_hours"], "wholesale-gpu-capacity": ["gpu_hours"],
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
  const priced = (need: Need) => offers.filter((offer) => estimate(offer, need, OPTIONS).best).length;
  // A category's own measure is used as soon as two tools can be priced by it, even if more would answer to a number of users.
  const own = lead ? Object.fromEntries(lead.map((id) => [id, usual(id)])) : null;
  if (own && priced(own) >= 2) return own;
  const tries = [["seats"], ...shared.slice(0, 6).map((id) => [id])].map((ids) => Object.fromEntries(ids.map((id) => [id, usual(id)])));
  let best: Need = { seats: usual("seats") }, most = 0;
  for (const need of tries) { const count = priced(need); if (count > most) { best = need; most = count; } }
  return best;
}

/** Measures offered beside the ones in use. */
export function offeredMetrics(offers: Offer[], need: Need) {
  return [...new Set([...Object.keys(need), "seats", ...sharedMetrics(offers, offers.length > 6 ? 3 : 1)])].filter((id) => metricById(id)?.usual);
}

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
