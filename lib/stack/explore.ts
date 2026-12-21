// What the landing page shows beyond the category sheet. Kept free of the database so it can be tested.

export type GapVendor = { id: number; name: string; slug: string | null; domain: string | null; young: number; old: number };
/** Companies with a known founding year, split into the two generations the landing page compares. */
export type Generations = { youngFrom: number; oldUntil: number; young: number; old: number; dated: number; vendors: GapVendor[] };
export type GapRow = GapVendor & { youngShare: number; oldShare: number };

/** Young is founded in the last five calendar years; old is more than ten years before that window opens. */
export const generationYears = (now = new Date()) => ({ youngFrom: now.getUTCFullYear() - 4, oldUntil: now.getUTCFullYear() - 11 });
/** A vendor needs this many companies across both generations for its split to be shown. */
export const GAP_MIN_COMPANIES = 80;

/**
 * The tools that lean hardest toward each generation, by the ratio of their shares.
 * One company is added to each side first, so a tool with almost none on one side does not win on a ratio alone.
 * Null when either generation is empty.
 */
export function pickGap(data: Generations, perSide = 8) {
  if (!data.young || !data.old) return null;
  const lean = (vendor: GapVendor) => ((vendor.young + 1) / data.young) / ((vendor.old + 1) / data.old);
  const rows: GapRow[] = data.vendors.filter((vendor) => vendor.young + vendor.old >= GAP_MIN_COMPANIES)
    .map((vendor) => ({ ...vendor, youngShare: vendor.young / data.young, oldShare: vendor.old / data.old }))
    .sort((a, b) => lean(b) - lean(a) || b.young - a.young || a.name.localeCompare(b.name));
  const young = rows.filter((row) => lean(row) > 1).slice(0, perSide).sort((a, b) => b.youngShare - a.youngShare);
  const old = rows.filter((row) => lean(row) < 1).slice(-perSide).sort((a, b) => b.oldShare - a.oldShare);
  if (!young.length && !old.length) return null;
  const top = Math.max(...[...young, ...old].flatMap((row) => [row.youngShare, row.oldShare]));
  // The axis ends on the next ten percent, and both lists share it.
  return { young, old, max: Math.max(0.1, Math.ceil(top * 10 - 1e-9) / 10) };
}

/** A category whose leader has more companies than this is too well known to feature as a race. */
export const RACE_MAX_LEADER = 400;

/** Whole weeks since the epoch: what the featured categories rotate on. */
export const weekNumber = (now = new Date()) => Math.floor(now.getTime() / (7 * 24 * 3600 * 1000));

/**
 * Categories whose runner-up is closest to the leader, `count` of them, moving through the closest `pool` week by week.
 * A category needs four vendors and a runner-up with real support to count as a race.
 * Categories led by a household name are left out: who leads cloud or LLMs surprises nobody.
 */
export function pickRaces(byCategory: Map<string, { companies: number }[]>, week: number, count = 3, pool = 9) {
  const close = [...byCategory].filter(([, rows]) => rows.length >= 4 && rows[1].companies >= 15 && rows[0].companies <= RACE_MAX_LEADER)
    .map(([id, rows]) => ({ id, closeness: rows[1].companies / rows[0].companies }))
    .sort((a, b) => b.closeness - a.closeness || a.id.localeCompare(b.id)).slice(0, pool);
  if (close.length <= count) return close.map((item) => item.id);
  const start = (week * count) % close.length;
  return Array.from({ length: count }, (_, i) => close[(start + i) % close.length].id);
}
