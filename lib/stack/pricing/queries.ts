import { query } from "../../db";
import { STACK_CATEGORIES } from "../providers";
import type { Included, Offer, Plan, Rate } from "./normalize";

export type PricingStatus = "public" | "contact" | "none" | "blocked";
export type VendorPricing = { id: number; status: PricingStatus; url: string | null; checked: string; changed: string; offer: Offer };

type PlanRow = { vendor_id: string; product: string | null; name: string; kind: Plan["kind"]; per: string; per_label: string | null; monthly: number | null; yearly: number | null; starting_at: boolean; minimum_units: number | null; maximum_units: number | null; is_floor: boolean; included: Included[]; highlights: string[]; quote: string; url: string };
type RateRow = { vendor_id: string; product: string | null; plan: string | null; metric: string; label: string; item: string | null; price: number | null; amount: number; quantity: number; unit: string; interval: Rate["interval"]; over_quantity: number | null; is_main: boolean; derived: string | null; quote: string; url: string };

/** Published prices of the given vendors, in the currency they are printed in. A vendor never looked at is left out. */
export async function getPricing(vendorIds: number[]): Promise<VendorPricing[]> {
  if (!vendorIds.length) return [];
  const ids = JSON.stringify(vendorIds), wanted = "vendor_id IN (SELECT value::bigint FROM jsonb_array_elements_text(@ids::jsonb))";
  const [heads, plans, rates] = await Promise.all([
    query<{ vendor_id: string; status: PricingStatus; url: string | null; currency: string | null; checked_at: Date; changed_at: Date }>(`SELECT vendor_id, status, url, currency, checked_at, changed_at FROM stack_pricing WHERE ${wanted}`, { ids }),
    query<PlanRow>(`SELECT vendor_id, product, name, kind, per, per_label, monthly::float8, yearly::float8, starting_at, minimum_units::float8, maximum_units::float8, is_floor, included, highlights, quote, url FROM stack_pricing_plans WHERE ${wanted} ORDER BY vendor_id, position`, { ids }),
    query<RateRow>(`SELECT vendor_id, product, plan, metric, label, item, price::float8, amount::float8, quantity::float8, unit, interval, over_quantity::float8, is_main, derived, quote, url FROM stack_pricing_rates WHERE ${wanted} ORDER BY vendor_id, position`, { ids }),
  ]);
  const group = <T extends { vendor_id: string }>(rows: T[]) => { const map = new Map<string, T[]>(); for (const row of rows) { const list = map.get(row.vendor_id); if (list) list.push(row); else map.set(row.vendor_id, [row]); } return map; };
  const plansOf = group(plans), ratesOf = group(rates);
  return heads.map((head) => ({
    id: Number(head.vendor_id), status: head.status, url: head.url, checked: new Date(head.checked_at).toISOString(), changed: new Date(head.changed_at).toISOString(),
    offer: {
      currency: head.currency ?? "USD",
      plans: (plansOf.get(head.vendor_id) ?? []).map((row): Plan => ({ product: row.product, name: row.name, kind: row.kind, per: row.per, perLabel: row.per_label, monthly: row.monthly, yearly: row.yearly, startingAt: row.starting_at, minimum: row.minimum_units, maximum: row.maximum_units, floor: row.is_floor, included: row.included, highlights: row.highlights, quote: row.quote, url: row.url })),
      rates: (ratesOf.get(head.vendor_id) ?? []).map((row): Rate => ({ product: row.product, plan: row.plan, metric: row.metric, label: row.label, item: row.item, price: row.price, amount: row.amount, quantity: row.quantity, unit: row.unit, interval: row.interval, over: row.over_quantity, main: row.is_main, derived: row.derived, quote: row.quote, url: row.url })),
    },
  }));
}

/** How many tools of each category publish a price, and how many were looked at. A tool counts in every category it belongs to: a price is worth comparing wherever it competes. */
export async function getPricingCounts() {
  const rows = await query<{ category: string; published: number; looked: number }>(`SELECT c.category, COUNT(*) FILTER (WHERE p.status = 'public')::int AS published, COUNT(*)::int AS looked
    FROM stack_pricing p JOIN vendors v ON v.id = p.vendor_id CROSS JOIN LATERAL (SELECT v.stack_category AS category UNION SELECT unnest(v.stack_also)) c
    WHERE v.stack_category IS NOT NULL AND v.stack_merged_into IS NULL GROUP BY 1`);
  const known = new Set<string>(STACK_CATEGORIES.map((category) => category.id));
  return rows.filter((row) => known.has(row.category));
}
