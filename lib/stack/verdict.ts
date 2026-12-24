import type { ToolComparison } from "./tool-queries";

// What a comparison of two tools comes down to, in sentences. Each is said only where the gap is wide and enough companies stand behind it.

const MIN_COMPANIES = 10;
const MIN_POINTS = 15;
export type Verdict = { kind: "reach" | "age" | "sector" | "both"; /** The tool the sentence favours, if any. */ tool: number | null; text: string };

const percent = (part: number, whole: number) => Math.round((part / whole) * 100);

export function verdicts(comparison: ToolComparison, names: Map<number, string>): Verdict[] {
  if (comparison.profiles.length !== 2) return [];
  const [a, b] = comparison.profiles, name = (id: number) => names.get(id) ?? "";
  const out: Verdict[] = [];
  const [more, less] = a.companies >= b.companies ? [a, b] : [b, a];
  if (more.companies >= MIN_COMPANIES && less.companies) {
    const times = more.companies / less.companies;
    out.push(times >= 1.25
      ? { kind: "reach", tool: more.id, text: `${name(more.id)} has ${times >= 1.95 ? `${times >= 9.5 ? Math.round(times) : Number(times.toFixed(1))} times` : `${Math.round((times - 1) * 100)}% more`} ${times >= 1.95 ? "the companies on record" : "companies on record"}.` }
      : { kind: "reach", tool: null, text: `Both have about as many companies on record.` });
  }
  if (a.dated >= MIN_COMPANIES && b.dated >= MIN_COMPANIES) {
    const share = (item: typeof a) => percent(item.young, item.dated);
    const [young, old] = share(a) >= share(b) ? [a, b] : [b, a];
    if (share(young) - share(old) >= MIN_POINTS) out.push({ kind: "age", tool: young.id, text: `${name(young.id)} is the newer companies’ pick: ${share(young)}% of its users with a known year were founded since ${comparison.youngFrom}, against ${share(old)}% for ${name(old.id)}.` });
  }
  if (a.companies >= MIN_COMPANIES && b.companies >= MIN_COMPANIES) {
    const share = (item: typeof a, sector: string) => percent(item.sectors.find((row) => row.id === sector)?.companies ?? 0, item.companies);
    const labels = new Map([...a.sectors, ...b.sectors].map((row) => [row.id, row.label]));
    const widest = [...labels].map(([id, label]) => ({ label, a: share(a, id), b: share(b, id) })).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b))[0];
    if (widest && Math.abs(widest.a - widest.b) >= MIN_POINTS) {
      const [high, low] = widest.a >= widest.b ? [a, b] : [b, a];
      out.push({ kind: "sector", tool: high.id, text: `${widest.label} leans to ${name(high.id)}: ${Math.max(widest.a, widest.b)}% of its users, against ${Math.min(widest.a, widest.b)}% for ${name(low.id)}.` });
    }
  }
  const both = comparison.pairs[0]?.companies ?? 0;
  if (both) out.push({ kind: "both", tool: null, text: `${both.toLocaleString("en-US")} ${both === 1 ? "company names" : "companies name"} both.` });
  return out;
}
