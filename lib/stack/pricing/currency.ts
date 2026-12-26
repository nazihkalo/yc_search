import type { Offer } from "./normalize";

// Prices are stored in the currency they are printed in. They are turned into
// dollars only to rank tools side by side, and the page says so. A price list in
// another currency is often not the dollar list converted, so this is approximate.

/** European Central Bank reference rates: units of each currency for one euro. */
export const RATES_DATE = "2026-12-24";
const PER_EURO: Record<string, number> = { EUR: 1, USD: 1.0695, GBP: 0.83718, JPY: 173.21, INR: 99.3505, CAD: 1.5362, AUD: 1.6412, SEK: 11.238, CHF: 0.9249 };

export const toDollars = (currency: string) => (PER_EURO[currency] ? PER_EURO.USD / PER_EURO[currency] : null);

/** The same offer in dollars, or null when its currency is not known. */
export function inDollars(offer: Offer): Offer | null {
  if (offer.currency === "USD") return offer;
  const factor = toDollars(offer.currency);
  // Nothing to convert: a page without a printed price has no currency either.
  if (factor === null) return offer.plans.every((plan) => !plan.monthly && !plan.yearly) && !offer.rates.length ? { ...offer, currency: "USD" } : null;
  const times = (value: number | null) => (value === null ? null : value * factor);
  return { currency: "USD", plans: offer.plans.map((plan) => ({ ...plan, monthly: times(plan.monthly), yearly: times(plan.yearly) })),
    rates: offer.rates.map((rate) => (rate.metric === "payment_percent" ? rate : { ...rate, price: times(rate.price), amount: rate.amount * factor })) };
}

const SIGNS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", INR: "₹", CAD: "CA$", AUD: "A$" };
/** "$20", "$0.0036", "€1,250". Small unit prices keep the digits that tell them apart. */
export function money(value: number, currency = "USD") {
  const sign = SIGNS[currency] ?? `${currency} `;
  if (value === 0) return `${sign}0`;
  if (value < 1) return `${sign}${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumSignificantDigits: 3 })}`.replace(/(\.\d)$/, "$10");
  const whole = Math.abs(value - Math.round(value)) < 0.005 || value >= 1000;
  return `${sign}${value.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}
