import { execute, query } from "../db";
import { COMMON_VENDOR_ENTITIES } from "../vendor-intelligence";
import { PROVIDERS } from "./providers";

// Trust pages name a vendor however their author likes: "Anthropic, PBC",
// "OpenAI OpCo, LLC", "Sentry (Functional Software, Inc.)". The vendor pipeline
// stores each spelling as its own vendor. Here the spellings are folded into
// one vendor for counting: vendors.stack_merged_into points at the vendor that
// stands for the group, and stack_edges reads through it. No vendor row or
// evidence row is changed or removed, so a wrong merge is undone by a rule fix.

// Words that say what kind of legal entity it is, or where, but not who.
const LEGAL = /\b(incorporated|inc|llc|l\.l\.c|ltd|limited|corp|corporation|company|gmbh|s\.?a\.?r\.?l|sas|plc|b\.?v|ag|pte|pty|pbc|opco|k\.?k|g\.?k|private|unlimited|operations|affiliates|international|holdings|group)\b\.?/gi;
const PLACES = /\b(usa|u\.s\.a?|united states|us|uk|united kingdom|ireland|emea|europe|eu|japan|singapore|australia|india|canada|france|germany|netherlands|israel|brazil|korea|apac|americas)\b\.?/gi;
// Words a vendor's own name may or may not carry: "Modal" and "Modal Labs", "Exa" and "Exa AI".
const OPTIONAL = /\b(labs?|technologies|technology|tech|ai|hq|software|systems|r and d)\b/gi;
// Words that mark a variant of a known vendor's main product, never a vendor of their own.
const PRODUCT = /\b(cloud|platform|data|analytics|computing|solutions|services|new)\b/gi;

const squash = (value: string) => value.replace(/&/g, " and ").replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
const strict = (value: string) => squash(value.replace(/fedramp.*$/i, " ").replace(/\.(com|io|ai|so|dev|co|app|net|org)\b/gi, " ").replace(LEGAL, " ").replace(PLACES, " "));
const loose = (value: string) => squash(strict(value).replace(OPTIONAL, " "));
// "Open AI" and "OpenAI" are one name written two ways. Very short names are left out: too many would collide.
const joined = (value: string) => { const key = strict(value).replace(/ /g, ""); return key.length >= 5 ? key : ""; };
/** Forms of a name to try, most exact first: as written, without optional words, then with trailing product words dropped one at a time. */
function forms(value: string) {
  const out = [strict(value), loose(value)];
  const words = loose(value).split(" ");
  while (words.length > 1 && new RegExp(PRODUCT.source, "i").test(words[words.length - 1])) { words.pop(); out.push(words.join(" ")); }
  return [...new Set(out.filter(Boolean))];
}

/** The separate names inside one label: "Sentry (Functional Software, Inc.)" names two, outer first. */
export function nameParts(name: string) {
  const DBA = /^(?:d\/b\/a|dba)\s+/i;
  const inner = [...name.matchAll(/\(([^)]+)\)/g)].map((match) => match[1].trim());
  const outer = name.replace(/\([^)]*\)/g, " ");
  // A trading name says more than the legal name before it, so it goes first.
  const [legal, trading] = outer.split(/\s+(?:d\/b\/a|dba)\s+/i);
  const traded = [...(trading ? [trading] : []), ...inner.filter((part) => DBA.test(part)).map((part) => part.replace(DBA, ""))];
  const rest = inner.filter((part) => !DBA.test(part)).map((part) => part.replace(/^(formerly|including|by|an?)\s+/i, ""));
  // A scrape sometimes runs a name into itself: "OpenAIOpenAI OpCo, LLC".
  return [...traded, ...legal.split(/\s+\/\s+/), ...rest].map((part) => part.replace(/[“”"]/g, "").trim().replace(/^([a-z0-9]{5,})\1(?=\s|,|$)/i, "$1")).filter(Boolean);
}

export type MergeVendor = { id: number; name: string; domain: string | null; links: number; registry: boolean; aliases?: string[] };

/**
 * Which vendor each duplicate folds into. An anchor is a vendor we can stand
 * behind: one in the registry, or one with its own domain. A name folds into
 * an anchor when, with legal and place words removed, it is the anchor's name
 * or alias. Names with no anchor are grouped with each other on the same form
 * less optional words ("TypeSafe" and "TypeSafe AI, Inc."), the most linked spelling standing for the group.
 */
export function planMerges(vendors: MergeVendor[]) {
  const anchors = vendors.filter((vendor) => vendor.registry || vendor.domain).sort((a, b) => Number(b.registry) - Number(a.registry) || b.links - a.links || a.id - b.id);
  // Exact keys beat loose ones, so "Google" never lands on "Google Cloud".
  const exact = new Map<string, MergeVendor>(), relaxed = new Map<string, MergeVendor>(), spaceless = new Map<string, MergeVendor>();
  const claim = (map: Map<string, MergeVendor>, key: string, vendor: MergeVendor) => { if (key && !map.has(key)) map.set(key, vendor); };
  // Every anchor claims its own name before any alias is considered: Okta lists Auth0 as an alias, but Auth0 is tracked itself.
  for (const anchor of anchors) claim(exact, strict(anchor.name), anchor);
  for (const anchor of anchors) for (const alias of anchor.aliases ?? []) claim(exact, strict(alias), anchor);
  for (const anchor of anchors) claim(relaxed, loose(anchor.name), anchor);
  for (const anchor of anchors) claim(spaceless, joined(anchor.name), anchor);
  // The whole name with its spaces closed up is tried before any word is dropped, so "Open AI" is OpenAI and never a vendor called "Open".
  const anchorFor = (part: string) => {
    const [first, ...shorter] = forms(part);
    if (!first) return undefined;
    return exact.get(first) ?? spaceless.get(joined(part)) ?? relaxed.get(first) ?? shorter.map((form) => exact.get(form) ?? relaxed.get(form)).find(Boolean);
  };
  // A plainly named vendor several companies list on its own is a product in its own right (Heroku), not a legal name to see through (Functional Software).
  const standalone = new Map<string, MergeVendor>();
  for (const vendor of vendors) if (!vendor.registry && !vendor.domain && vendor.links >= 3 && nameParts(vendor.name).length === 1) claim(standalone, strict(vendor.name), vendor);

  const merges = new Map<number, number>();
  const anchorIds = new Set(anchors.map((anchor) => anchor.id));
  const orphans: MergeVendor[] = [];
  for (const vendor of vendors) {
    // A vendor in the registry or with its own domain is never folded away.
    if (anchorIds.has(vendor.id)) continue;
    const parts = nameParts(vendor.name);
    // "Google LLC (Google Cloud)" names a product of the same company, so the product wins; "Heroku (Salesforce)" names a parent, so it does not.
    const product = parts.slice(1).find((part) => strict(part).startsWith(`${strict(parts[0])} `) && anchorFor(part));
    const own = parts.length > 1 && !product && !anchorFor(parts[0]) ? standalone.get(strict(parts[0])) : undefined;
    const target = product ? anchorFor(product) : own ? (own.id === vendor.id ? undefined : own) : parts.map(anchorFor).find(Boolean);
    if (target) merges.set(vendor.id, target.id); else orphans.push(vendor);
  }
  const groups = new Map<string, MergeVendor[]>();
  for (const orphan of orphans) { const key = loose(nameParts(orphan.name)[0] ?? orphan.name); if (key) groups.set(key, [...(groups.get(key) ?? []), orphan]); }
  for (const group of groups.values()) {
    const [lead, ...rest] = group.sort((a, b) => b.links - a.links || a.name.length - b.name.length || a.id - b.id);
    for (const other of rest) merges.set(other.id, lead.id);
  }
  // The view reads one step, so a merge never points at a vendor that is itself merged.
  for (const [from, to] of merges) { let end = to; for (let hops = 0; merges.has(end) && hops < 10; hops++) end = merges.get(end)!; if (end === from) merges.delete(from); else merges.set(from, end); }
  return merges;
}

const REGISTRY_ALIASES = new Map<string, string[]>([
  ...COMMON_VENDOR_ENTITIES.filter((entity) => entity.domain).map((entity): [string, string[]] => [entity.domain!, entity.aliases]),
  ...PROVIDERS.filter((provider) => provider.aliases?.length).map((provider): [string, string[]] => [provider.domain, provider.aliases!]),
]);

/** Recomputes every merge from the current vendor list; safe to run at any time. */
export async function mergeDuplicateVendors() {
  const rows = await query<{ id: string; name: string; domain: string | null; links: number; registry: boolean; merged: string | null }>(`
    SELECT v.id, v.canonical_name AS name, NULLIF(v.domain, '') AS domain, v.stack_merged_into AS merged, (p.vendor_id IS NOT NULL) AS registry,
      (SELECT COUNT(*)::int FROM company_vendors cv WHERE cv.vendor_id = v.id) + (SELECT COUNT(*)::int FROM stack_customer_evidence e WHERE e.vendor_id = v.id AND e.company_id IS NOT NULL) AS links
    FROM vendors v LEFT JOIN stack_providers p ON p.vendor_id = v.id`);
  const plan = planMerges(rows.map((row) => ({ id: Number(row.id), name: row.name, domain: row.domain, links: row.links, registry: row.registry, aliases: row.domain ? REGISTRY_ALIASES.get(row.domain) : undefined })));
  let changed = 0;
  for (const row of rows) {
    const target = plan.get(Number(row.id)) ?? null;
    if ((row.merged === null ? null : Number(row.merged)) === target) continue;
    await execute("UPDATE vendors SET stack_merged_into = @target WHERE id = @id", { id: Number(row.id), target });
    changed++;
  }
  return { merged: plan.size, changed };
}
