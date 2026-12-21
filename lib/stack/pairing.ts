// Which tools a vendor's customers use more than companies in general do. Kept free of the database so it can be tested.

/** Another tool, and how many of this vendor's customers also use it. */
export type PairedVendor = { id: number; name: string; slug: string | null; domain: string | null; category: string; shared: number };
/** Companies with two or more known tools, and how many of them use each vendor: what a pairing is compared against. */
export type PairingBase = { companies: number; totals: Map<number, number> };
export type PairRow = PairedVendor & { total: number; share: number; baseline: number; lift: number };

/** Below this many customers with another known tool, a vendor's pairings are too thin to rank. */
export const PAIR_MIN_CUSTOMERS = 20;
/** A pairing needs this many shared companies, and this share of the vendor's customers, to be shown. */
export const PAIR_MIN_SHARED = 5;
export const PAIR_MIN_SHARE = 0.03;
/** How many times more common than usual a tool must be among the customers to count as standing out. */
export const PAIR_MIN_LIFT = 1.5;

const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25];
/** An axis end just past `top`, and the step between its ticks, giving at most six steps. */
export function pairAxis(top: number) {
  const step = STEPS.find((size) => top <= size * 6) ?? 0.25;
  // Rounded, so six steps of 0.1 end on 0.6 and not a hair past it.
  const max = Math.min(1, Math.round(Math.max(1, Math.ceil(top / step - 1e-9)) * step * 100) / 100);
  return { max, step };
}

/**
 * The tools most over-represented among a vendor's customers, strongest first.
 * `customers` and the base both count only companies with two or more known tools: a company known for one tool can show no pairing.
 * Small overlaps are left out, so a tool with six users does not top the list by sharing all of them.
 * Null when the vendor has too few such customers or nothing stands out.
 */
export function pickPairs(paired: PairedVendor[], customers: number, base: PairingBase, limit = 8) {
  if (customers < PAIR_MIN_CUSTOMERS || !base.companies) return null;
  const needed = Math.max(PAIR_MIN_SHARED, Math.ceil(customers * PAIR_MIN_SHARE));
  const rows = paired.flatMap((vendor): PairRow[] => {
    // The base is cached apart from the page, so a vendor may be missing from it or behind its own count for a few minutes.
    const total = Math.max(base.totals.get(vendor.id) ?? 0, vendor.shared);
    if (vendor.shared < needed) return [];
    const share = vendor.shared / customers, baseline = total / base.companies;
    return [{ ...vendor, total, share, baseline, lift: share / baseline }];
  }).filter((row) => row.lift >= PAIR_MIN_LIFT)
    .sort((a, b) => b.lift - a.lift || b.shared - a.shared || a.name.localeCompare(b.name)).slice(0, limit);
  if (!rows.length) return null;
  return { rows, customers, ...pairAxis(Math.max(...rows.map((row) => row.share))) };
}
