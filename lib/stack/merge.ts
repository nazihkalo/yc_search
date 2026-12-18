import { execute, query } from "../db";
import { COMMON_VENDOR_ENTITIES } from "../vendor-intelligence";
import { PROVIDERS } from "./providers";

// Trust pages name a vendor however their author likes: "Anthropic, PBC",
// "OpenAI OpCo, LLC", "Grammarly Poland Sp z.o.o.". The vendor pipeline stores
// each spelling as its own vendor. Here they are resolved to one entity for
// counting: vendors.stack_merged_into points at the vendor that stands for the
// group, and stack_edges reads through it. Why each one was folded is kept in
// stack_entity_links, where a person's decision (method 'manual') always wins.
// No vendor or evidence row is changed or removed, so a wrong merge is undone
// by a rule fix or an override.

// Words that say what kind of legal entity it is, or where, but not who.
const LEGAL = /\b(incorporated|inc|llc|l\.l\.c|ltd|limited|corp|corporation|company|gmbh|s\.?a\.?r\.?l|sas|plc|b\.?v|ag|pte|pty|pbc|opco|k\.?k|g\.?k|private|unlimited|ulc|limitada|operations|affiliates|international|holdings|group)\b\.?/gi;
// Legal forms that are also ordinary words or initials ("AB", "SA", "Co"), so they only count where a legal form is written: at the end of the name.
const LEGAL_END = /[\s,]+(?:sp\.? ?z\.? ?o\.? ?o|s\.?a|s\.?l\.?u?|s\.?r\.?l|s\.?r\.?o|s\.?p\.?a|s\.?c\.?a|n\.?v|a\/s|aps|oyj?|ab|as|asa|se|kft|zrt|d\.?o\.?o|sdn\.? bhd|pvt|llp|l\.?p|co|oü|ehf|lda|ltda|kg|ug|ooo|tov|jsc|e\.?v|bvba)\.?$/i;
// Some languages put the legal form first: "Limited Liability Company “Grammarly Ukraine”".
const LEGAL_START = /^(?:limited liability company|public joint stock company|joint stock company|llc|ooo|tov|jsc|the)\s+/i;
// A place names a branch, never the brand, so it only counts after the first word: "Grammarly Poland", but not "China Mobile" or "Bank of Ireland".
const PLACE_WORDS = String.raw`usa|america|u\.s\.a?|united states|us|uk|united kingdom|ireland|emea|europe|eu|japan|singapore|australia|india|canada|france|germany|deutschland|netherlands|nederland|israel|brazil|brasil|korea|apac|americas|north america|latin america|latam|asia pacific|poland|polska|ukraine|spain|españa|italy|italia|sweden|switzerland|mexico|china|hong kong|taiwan|uae|portugal|denmark|norway|finland|belgium|austria|czech republic|romania|hungary|greece|luxembourg|estonia|lithuania|latvia|bulgaria|serbia|croatia|turkey|philippines|indonesia|malaysia|thailand|vietnam|argentina|colombia|chile|peru|new zealand|south africa|costa rica|saudi arabia|arabia|qatar|slovakia|slovenia|asiapac`;
const PLACES = new RegExp(String.raw`(?<=\S[\s,(]+)(?<!\bof\s+)(${PLACE_WORDS})\b\.?`, "gi");
// A country or region written last: "ZF Digital Solutions France".
const PLACE_END = new RegExp(String.raw`[\s,]+(?:${PLACE_WORDS})\.?$`, "i");
// Words a vendor's own name may or may not carry: "Modal" and "Modal Labs", "Exa" and "Exa AI".
const OPTIONAL = /\b(labs?|technologies|technology|tech|ai|hq|software|systems|r and d)\b/gi;
// Words that mark a variant of a known vendor's main product, never a vendor of their own.
const PRODUCT = /\b(cloud|platform|data|analytics|computing|solutions|services|new)\b/gi;
// First words too common to identify a brand on their own.
const COMMON_FIRST = new Set(["data", "cloud", "open", "first", "new", "global", "digital", "smart", "united", "national", "general", "american", "international", "advanced", "premier", "next"]);

const squash = (value: string) => value.replace(/&/g, " and ").replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
export function strict(value: string) {
  let name = value.replace(/fedramp.*$/i, " ").replace(/\.(com|io|ai|so|dev|co|app|net|org)\b/gi, " ").replace(/[“”"«»„]/g, " ").trim();
  // Forms stack ("Acme Poland Sp. z o.o."), so strip until nothing more comes off.
  for (let pass = 0; pass < 4; pass++) {
    const before = name;
    name = name.replace(LEGAL_START, "").replace(LEGAL, " ").replace(PLACES, " ").replace(/[\s,.;:()&–-]+$/, "").replace(LEGAL_END, "").trim();
    if (name === before) break;
  }
  return squash(name);
}
const loose = (value: string) => squash(strict(value).replace(OPTIONAL, " "));
// "Open AI" and "OpenAI" are one name written two ways. Very short names are left out: too many would collide.
const joined = (value: string) => { const key = strict(value).replace(/ /g, ""); return key.length >= 5 ? key : ""; };
export const namesLegalEntity = (value: string) => new RegExp(LEGAL.source, "i").test(value) || LEGAL_END.test(value.replace(/[\s,.;:()]+$/, "")) || LEGAL_START.test(value.trim());
const namesPlace = (value: string) => new RegExp(PLACES.source, "i").test(value);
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
  return [...traded, ...legal.split(/\s+\/\s+/), ...rest].map((part) => part.replace(/[“”"]/g, "").trim().replace(/^([a-z0-9]{4,})\1(?=\s|,|$)/i, "$1")).filter(Boolean);
}

export type Relation = "same" | "subsidiary" | "product_of";
export type MergeVendor = { id: number; name: string; domain: string | null; links: number; registry: boolean; aliases?: string[]; pages?: (string | number)[] };
/** Why one vendor counts as another. `method` names the rule; 'manual' is a person's decision. */
export type Decision = { target: number; relation: Relation; method: "name" | "spacing" | "optional_words" | "legal_name" | "same_key" | "same_page" | "site" | "manual"; confidence: number };
export type Override = { target: number | null; relation: Relation };
const CONFIDENCE: Record<Decision["method"], number> = { manual: 1, name: 0.99, spacing: 0.97, optional_words: 0.95, legal_name: 0.93, same_key: 0.9, same_page: 0.9, site: 0.96 };

/**
 * Which vendor each duplicate folds into, and why. An anchor is a vendor we
 * can stand behind: one in the registry, or one with its own domain. A name
 * folds into an anchor when, with legal and place words removed, it is the
 * anchor's name or alias. Names with no anchor are grouped with each other on
 * the same form less optional words ("TypeSafe" and "TypeSafe AI, Inc."), the
 * most linked spelling standing for the group. A legal entity listed on the
 * same page as its brand ("Stripe Payments Europe, Ltd." beside "Stripe")
 * folds into the brand. `overrides` are a person's decisions: a target folds
 * the vendor there, and null keeps it on its own whatever the rules say.
 * `confirmed` maps a vendor to the brand whose own website prints its name as
 * the brand's legal entity (see lib/stack/identity.ts).
 */
export function planDecisions(vendors: MergeVendor[], overrides: Map<number, Override> = new Map(), confirmed: Map<number, number> = new Map()) {
  const anchors = vendors.filter((vendor) => vendor.registry || vendor.domain).sort((a, b) => Number(b.registry) - Number(a.registry) || b.links - a.links || a.id - b.id);
  // Exact keys beat loose ones, so "Google" never lands on "Google Cloud".
  const exact = new Map<string, MergeVendor>(), relaxed = new Map<string, MergeVendor>(), spaceless = new Map<string, MergeVendor>();
  const claim = (map: Map<string, MergeVendor>, key: string, vendor: MergeVendor) => { if (key && !map.has(key)) map.set(key, vendor); };
  // Every anchor claims its own name before any alias is considered: Okta lists Auth0 as an alias, but Auth0 is tracked itself.
  for (const anchor of anchors) claim(exact, strict(anchor.name), anchor);
  for (const anchor of anchors) for (const alias of anchor.aliases ?? []) claim(exact, strict(alias), anchor);
  for (const anchor of anchors) claim(relaxed, loose(anchor.name), anchor);
  for (const anchor of anchors) claim(spaceless, joined(anchor.name), anchor);
  type Hit = { vendor: MergeVendor; method: Decision["method"] };
  const hit = (vendor: MergeVendor | undefined, method: Decision["method"]): Hit | undefined => (vendor ? { vendor, method } : undefined);
  // The whole name with its spaces closed up is tried before any word is dropped, so "Open AI" is OpenAI and never a vendor called "Open".
  const byName = (part: string): Hit | undefined => {
    const [first, ...shorter] = forms(part);
    if (!first) return undefined;
    return hit(exact.get(first), "name") ?? hit(spaceless.get(joined(part)), "spacing") ?? hit(relaxed.get(first), "optional_words")
      ?? hit(shorter.map((form) => exact.get(form) ?? relaxed.get(form)).find(Boolean), "optional_words");
  };
  // A page that writes "Functional Software, Inc. (Sentry)" teaches that the legal entity is Sentry, so "Functional Software" alone folds too.
  // Only a legal entity's name is learned: in "Mailgun (Sinch)" the other name is a parent company, a vendor in its own right.
  const legalNames = new Map<string, MergeVendor | null>();
  for (const vendor of vendors) {
    const parts = nameParts(vendor.name);
    const known = parts.map(byName).find(Boolean);
    if (!known || parts.length < 2) continue;
    for (const part of parts) {
      const key = strict(part);
      // "Google LLC (Google Cloud)" names a product of Google, which does not make Google that product.
      if (!key || byName(part) || !namesLegalEntity(part) || parts.some((other) => strict(other).startsWith(`${key} `))) continue;
      // Two vendors claiming one legal name means the pages disagree, so it teaches nothing.
      legalNames.set(key, legalNames.has(key) && legalNames.get(key)?.id !== known.vendor.id ? null : known.vendor);
    }
  }
  const anchorFor = (part: string): Hit | undefined => byName(part) ?? hit(legalNames.get(strict(part)) ?? undefined, "legal_name");
  // A plainly named vendor several companies list on its own is a product in its own right (Heroku), not a legal name to see through (Functional Software).
  const standalone = new Map<string, MergeVendor>();
  for (const vendor of vendors) if (!vendor.registry && !vendor.domain && vendor.links >= 3 && nameParts(vendor.name).length === 1) claim(standalone, strict(vendor.name), vendor);

  const decisions = new Map<number, Decision>();
  const decide = (from: MergeVendor, target: number, method: Decision["method"], relation?: Relation) =>
    decisions.set(from.id, { target, method, confidence: CONFIDENCE[method], relation: relation ?? (method === "same_page" || namesPlace(from.name) ? "subsidiary" : "same") });
  const anchorIds = new Set(anchors.map((anchor) => anchor.id));
  const orphans: MergeVendor[] = [];
  for (const vendor of vendors) {
    const override = overrides.get(vendor.id);
    if (override) { if (override.target !== null && override.target !== vendor.id) decide(vendor, override.target, "manual", override.relation); continue; }
    // A vendor in the registry or with its own domain is never folded away.
    if (anchorIds.has(vendor.id)) continue;
    const parts = nameParts(vendor.name);
    // "Google LLC (Google Cloud)" names a product of the same company, so the product wins; "Heroku (Salesforce)" names a parent, so it does not.
    const product = parts.slice(1).find((part) => strict(part).startsWith(`${strict(parts[0])} `) && anchorFor(part));
    const own = parts.length > 1 && !product && !anchorFor(parts[0]) ? standalone.get(strict(parts[0])) : undefined;
    const target = product ? anchorFor(product) : own ? (own.id === vendor.id ? undefined : hit(own, "name")) : parts.map(anchorFor).find(Boolean);
    if (target) decide(vendor, target.vendor.id, target.method); else orphans.push(vendor);
  }
  const groups = new Map<string, MergeVendor[]>();
  // A key of one letter is not a name: "X" and "X.AI LLC" share nothing but an initial.
  for (const orphan of orphans) { const key = loose(nameParts(orphan.name)[0] ?? orphan.name); if (key.length >= 2) groups.set(key, [...(groups.get(key) ?? []), orphan]); }
  for (const group of groups.values()) {
    const [lead, ...rest] = group.sort((a, b) => b.links - a.links || a.name.length - b.name.length || a.id - b.id);
    for (const other of rest) decide(other, lead.id, "same_key");
  }
  // What is left has no vendor of the same name. A legal entity on the same page as its brand is that brand's branch: the page's author listed both.
  const brandOnPage = new Map<string, MergeVendor>();
  const kept = (vendor: MergeVendor) => !decisions.has(vendor.id) && overrides.get(vendor.id)?.target !== null;
  for (const vendor of vendors) {
    if (decisions.has(vendor.id)) continue;
    const key = strict(nameParts(vendor.name)[0] ?? vendor.name);
    if (key && !key.includes(" ") && key.length >= 4 && !COMMON_FIRST.has(key)) for (const page of vendor.pages ?? []) claim(brandOnPage, `${page}\n${key}`, vendor);
  }
  for (const vendor of orphans) {
    if (!kept(vendor) || !namesLegalEntity(vendor.name)) continue;
    const [brand, second] = strict(nameParts(vendor.name)[0] ?? vendor.name).split(" ");
    if (!second) continue;
    const parent = (vendor.pages ?? []).map((page) => brandOnPage.get(`${page}\n${brand}`)).find((candidate) => candidate && candidate.id !== vendor.id && !overrides.has(candidate.id));
    if (parent) decide(vendor, parent.id, "same_page");
  }
  // A name the rules could not place, which the brand's own site prints as its legal entity.
  const ids = new Set(vendors.map((vendor) => vendor.id));
  for (const vendor of vendors) {
    const brand = confirmed.get(vendor.id);
    if (brand !== undefined && brand !== vendor.id && ids.has(brand) && kept(vendor) && !anchorIds.has(vendor.id)) decide(vendor, brand, "site");
  }
  // The view reads one step, so a merge never points at a vendor that is itself merged.
  for (const [from, decision] of decisions) {
    let end = decision.target;
    for (let hops = 0; decisions.has(end) && hops < 10; hops++) end = decisions.get(end)!.target;
    if (end === from) decisions.delete(from); else decision.target = end;
  }
  return decisions;
}

// Legal forms as they are written at the end of a name. Matched with their usual capitals, so a word like "as" or "se" is never taken for one.
const FORM_END = /[\s,]+(?:Inc|Incorporated|LLC|L\.L\.C|Ltd|Limited|Corp|Corporation|GmbH|PBC|Pte|Pty|PLC|plc|B\.V|BV|N\.V|NV|AG|SE|AB|AS|ASA|SA|S\.A|SAS|SARL|S\.à r\.l|S\.r\.l|S\.R\.L|S\.L|S\.L\.U|s\.r\.o|Oy|ApS|A\/S|K\.K|G\.K|LLP|LP|KG|UG|ULC|LTDA|Ltda|OÜ|Sp\.? ?z\.? ?o\.? ?o|Co)\.?$/;
/** A vendor's name as people say it: "Grammarly Inc." is Grammarly. Product names and anything in brackets are left alone. */
export function displayName(name: string) {
  if (/[()\/]/.test(name)) return name;
  let out = name.trim();
  for (let pass = 0; pass < 3; pass++) { const next = out.replace(FORM_END, "").replace(/[\s,]+$/, ""); if (next === out || next.length < 2 || !strict(next)) break; out = next; }
  return out;
}

/** A name with the country or region at its end taken off, when what is left is still the same name. */
function withoutPlace(name: string) {
  if (/[()\/]/.test(name)) return name;
  const out = name.replace(PLACE_END, "").replace(/[\s,]+$/, "");
  return out.length >= 2 && out !== name && strict(out) && strict(out) === strict(name) ? out : name;
}

/**
 * The name each standing vendor is shown under, where it differs from the one
 * stored. A vendor that stands for a group of spellings takes the shortest
 * clean spelling of the same name in the group ("MessageBird UK Limited",
 * "MessageBird B.V" and "MessageBird" show as MessageBird), and a group of
 * country entities takes the name they share ("ZF Digital Solutions"). A name another
 * standing vendor already shows is never taken.
 */
export function planNames(vendors: MergeVendor[], decisions: Map<number, Decision>) {
  // Members the rules folded by name, and ones a person folded as the same firm or a subsidiary. The name checks below still decide what may stand for the group.
  const members = new Map<number, MergeVendor[]>();
  for (const vendor of vendors) { const decision = decisions.get(vendor.id); if (decision && (decision.method === "same_key" || decision.method === "name" || (decision.method === "manual" && decision.relation !== "product_of"))) members.set(decision.target, [...(members.get(decision.target) ?? []), vendor]); }
  const standing = vendors.filter((vendor) => !decisions.has(vendor.id));
  const taken = new Set(standing.map((vendor) => vendor.name.toLowerCase()));
  const names = new Map<number, string>();
  for (const vendor of [...standing].sort((a, b) => b.links - a.links || a.id - b.id)) {
    const own = displayName(vendor.name);
    // A tracked vendor keeps its own name; a group nobody tracks is named by its plainest spelling.
    const spellings = vendor.registry || vendor.domain ? [] : (members.get(vendor.id) ?? []).map((member) => displayName(member.name))
      // Only the start of the vendor's own name may stand for it: "MessageBird" for "MessageBird UK", never a sibling's "… Italy" for "… France".
      .filter((spelling) => !/[()\/]/.test(spelling) && spelling.length >= 2 && spelling.length < own.length && strict(spelling) === strict(own) && own.toLowerCase().startsWith(`${spelling.toLowerCase()} `));
    // Country entities of one firm ("… France SARL", "… Germany GmbH") show under the name they share, not under one country.
    const shared = withoutPlace(own);
    if (!vendor.registry && !vendor.domain && shared !== own && (members.get(vendor.id) ?? []).some((member) => { const other = displayName(member.name); return other.toLowerCase() !== own.toLowerCase() && withoutPlace(other).toLowerCase() === shared.toLowerCase(); })) spellings.push(shared);
    const best = [own, ...spellings].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
    if (best === vendor.name || taken.has(best.toLowerCase())) continue;
    taken.add(best.toLowerCase());
    names.set(vendor.id, best);
  }
  return names;
}

/**
 * Names worth checking against a brand's website: a vendor the rules left on
 * its own whose name starts with another vendor's whole name ("Hetzner Online
 * GmbH" and "Hetzner"). Most are different products ("Uber Freight"), which is
 * why only the brand's own site can settle it. Returns brand id -> vendor ids.
 */
export function planSiteChecks(vendors: MergeVendor[], overrides: Map<number, Override> = new Map(), confirmed: Map<number, number> = new Map()) {
  const decisions = planDecisions(vendors, overrides, confirmed);
  const key = (vendor: MergeVendor) => strict(nameParts(vendor.name)[0] ?? vendor.name);
  const brands = new Map<string, MergeVendor>();
  const standing = vendors.filter((vendor) => !decisions.has(vendor.id)).sort((a, b) => Number(b.registry) - Number(a.registry) || Number(Boolean(b.domain)) - Number(Boolean(a.domain)) || b.links - a.links || a.id - b.id);
  for (const vendor of standing) { const name = key(vendor); if (name.length >= 3 && !COMMON_FIRST.has(name) && !brands.has(name)) brands.set(name, vendor); }
  const checks = new Map<number, number[]>();
  for (const vendor of standing) {
    if (vendor.registry || vendor.domain || overrides.has(vendor.id)) continue;
    const words = key(vendor).split(" ");
    for (let length = words.length - 1; length >= 1; length--) {
      const brand = brands.get(words.slice(0, length).join(" "));
      if (!brand || brand.id === vendor.id) continue;
      checks.set(brand.id, [...(checks.get(brand.id) ?? []), vendor.id]);
      break;
    }
  }
  return checks;
}

/** Which vendor each duplicate folds into: `planDecisions` without the reasons. */
export function planMerges(vendors: MergeVendor[], overrides?: Map<number, Override>) {
  return new Map([...planDecisions(vendors, overrides)].map(([from, decision]) => [from, decision.target]));
}

const REGISTRY_ALIASES = new Map<string, string[]>([
  ...COMMON_VENDOR_ENTITIES.filter((entity) => entity.domain).map((entity): [string, string[]] => [entity.domain!, entity.aliases]),
  ...PROVIDERS.filter((provider) => provider.aliases?.length).map((provider): [string, string[]] => [provider.domain, provider.aliases!]),
]);
/** Other names the registry knows a vendor by, looked up by its domain. */
export const aliasesFor = (domain: string | null) => (domain ? REGISTRY_ALIASES.get(domain) : undefined);

/** Everything the rules read: the vendors, people's decisions, and what brand websites have confirmed. */
export async function loadMergeState() {
  const [rows, links, checks] = await Promise.all([
    query<{ id: string; name: string; shown: string | null; domain: string | null; links: number; registry: boolean; merged: string | null; pages: string[] }>(`
      SELECT v.id, v.canonical_name AS name, v.stack_name AS shown, NULLIF(v.domain, '') AS domain, v.stack_merged_into AS merged, (p.vendor_id IS NOT NULL) AS registry,
        (SELECT COUNT(*)::int FROM company_vendors cv WHERE cv.vendor_id = v.id) + (SELECT COUNT(*)::int FROM stack_customer_evidence e WHERE e.vendor_id = v.id AND e.company_id IS NOT NULL) AS links,
        COALESCE((SELECT ARRAY_AGG(DISTINCT cv.evidence_url) FROM company_vendors cv WHERE cv.vendor_id = v.id AND cv.evidence_url IS NOT NULL), '{}') AS pages
      FROM vendors v LEFT JOIN stack_providers p ON p.vendor_id = v.id`),
    query<{ vendor_id: string; target_id: string | null; relation: Relation; method: string; confidence: string }>("SELECT vendor_id, target_id, relation, method, confidence FROM stack_entity_links"),
    query<{ vendor_id: string; brand_id: string }>("SELECT vendor_id, brand_id FROM stack_site_checks WHERE found"),
  ]);
  const overrides = new Map(links.filter((link) => link.method === "manual").map((link): [number, Override] => [Number(link.vendor_id), { target: link.target_id === null ? null : Number(link.target_id), relation: link.relation }]));
  const confirmed = new Map(checks.map((check) => [Number(check.vendor_id), Number(check.brand_id)]));
  const vendors = rows.map((row): MergeVendor => ({ id: Number(row.id), name: row.name, domain: row.domain, links: row.links, registry: row.registry, aliases: aliasesFor(row.domain), pages: row.pages }));
  return { rows, links, vendors, overrides, confirmed };
}

/** Recomputes every decision from the current vendor list; safe to run at any time. */
export async function mergeDuplicateVendors() {
  const { rows, links, vendors, overrides, confirmed } = await loadMergeState();
  const plan = planDecisions(vendors, overrides, confirmed);
  let changed = 0;
  for (const row of rows) {
    const target = plan.get(Number(row.id))?.target ?? null;
    if ((row.merged === null ? null : Number(row.merged)) === target) continue;
    await execute("UPDATE vendors SET stack_merged_into = @target WHERE id = @id", { id: Number(row.id), target });
    changed++;
  }
  // The record of why: one row per folded vendor, rewritten only where the decision moved. A person's rows are never touched.
  const recorded = new Map(links.filter((link) => link.method !== "manual").map((link) => [Number(link.vendor_id), link]));
  for (const [id, decision] of plan) {
    if (decision.method === "manual") continue;
    const before = recorded.get(id);
    recorded.delete(id);
    if (before && Number(before.target_id) === decision.target && before.method === decision.method && before.relation === decision.relation) continue;
    await execute(`INSERT INTO stack_entity_links (vendor_id, target_id, relation, method, confidence) VALUES (@id, @target, @relation, @method, @confidence)
      ON CONFLICT (vendor_id) DO UPDATE SET target_id = EXCLUDED.target_id, relation = EXCLUDED.relation, method = EXCLUDED.method, confidence = EXCLUDED.confidence, decided_at = NOW()
      WHERE stack_entity_links.method <> 'manual'`, { id, ...decision });
  }
  for (const id of recorded.keys()) await execute("DELETE FROM stack_entity_links WHERE vendor_id = @id AND method <> 'manual'", { id });
  const names = planNames(vendors, plan);
  let renamed = 0;
  for (const row of rows) {
    const shown = names.get(Number(row.id)) ?? null;
    if (shown === row.shown) continue;
    await execute("UPDATE vendors SET stack_name = @shown WHERE id = @id", { id: Number(row.id), shown });
    renamed++;
  }
  return { merged: plan.size, changed, renamed };
}

/** Finds one vendor by id or by its exact name, for a person's decision. */
async function vendorNamed(reference: string) {
  const rows = /^\d+$/.test(reference)
    ? await query<{ id: string; name: string }>("SELECT id, canonical_name AS name FROM vendors WHERE id = @id", { id: Number(reference) })
    : await query<{ id: string; name: string }>("SELECT id, canonical_name AS name FROM vendors WHERE LOWER(canonical_name) = LOWER(@name) ORDER BY id", { name: reference.trim() });
  if (rows.length !== 1) throw new Error(rows.length ? `${rows.length} vendors are named "${reference}"; use an id: ${rows.map((row) => row.id).join(", ")}` : `No vendor is named "${reference}"`);
  return { id: Number(rows[0].id), name: rows[0].name };
}

/**
 * Records a person's decision about one vendor, then recomputes. `into` folds
 * it into another vendor, null keeps it on its own, and "rules" hands the
 * vendor back to the rules.
 */
export async function overrideVendor(vendor: string, into: string | null | "rules", relation: Relation = "same", note: string | null = null) {
  const from = await vendorNamed(vendor);
  if (into === "rules") await execute("DELETE FROM stack_entity_links WHERE vendor_id = @id AND method = 'manual'", { id: from.id });
  else {
    const target = into === null ? null : await vendorNamed(into);
    if (target?.id === from.id) throw new Error("A vendor cannot be merged into itself");
    await execute(`INSERT INTO stack_entity_links (vendor_id, target_id, relation, method, confidence, note) VALUES (@id, @target, @relation, 'manual', 1, @note)
      ON CONFLICT (vendor_id) DO UPDATE SET target_id = EXCLUDED.target_id, relation = EXCLUDED.relation, method = 'manual', confidence = 1, note = EXCLUDED.note, decided_at = NOW()`,
      { id: from.id, target: target?.id ?? null, relation, note });
  }
  return { vendor: from, ...(await mergeDuplicateVendors()) };
}
