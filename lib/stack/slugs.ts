import { execute, query, withTransaction } from "../db";
import { SLUG_SCHEMA } from "./schema";

// Readable addresses: /company/cognition, not /company/cognition-x638.
//
// A slug is given out once and kept: stack_slugs never deletes a row, so an
// address Google has indexed keeps pointing at the same company. The first
// company with a name gets the bare name; a later one with the same name gets
// its domain ("mercury-ai"), then a number. A company whose name changes gets
// a new slug, and its old one stays as a redirect (current = false).

export type SlugKind = "company" | "vendor";

export const slugify = (name: string, fallback: string) =>
  name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-$/, "") || fallback;

const hostOf = (website: string | null) => {
  if (!website) return null;
  try { return new URL(/^https?:/i.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, ""); } catch { return null; }
};

/** Addresses to try for one entity, best first: its name, then its name with its domain, then numbered. */
export function slugCandidates(kind: SlugKind, name: string, website: string | null) {
  const base = slugify(name, kind);
  const host = hostOf(website);
  const hostSlug = host ? slugify(host, "") : "";
  const withHost = !hostSlug || hostSlug === base ? null : hostSlug.startsWith(`${base}-`) ? hostSlug : `${base}-${hostSlug}`;
  return { base, ordered: [base, ...(withHost ? [withHost] : [])], numbered: (n: number) => `${base}-${n}` };
}

export type SlugEntity = { id: number; name: string; website: string | null };
export type SlugRow = { slug: string; entity_id: number; current: boolean };
export type SlugChange = { id: number; slug: string };

/**
 * Which entities need a new current slug. Entities are given most prominent
 * first, so the best-known company gets the bare name on the first run.
 * Pure: the same rows and entities always give the same plan.
 */
export function planSlugs(kind: SlugKind, entities: SlugEntity[], rows: SlugRow[]): SlugChange[] {
  const owner = new Map(rows.map((row) => [row.slug, row.entity_id]));
  const current = new Map(rows.filter((row) => row.current).map((row) => [row.entity_id, row.slug]));
  const changes: SlugChange[] = [];
  for (const entity of entities) {
    const { ordered, numbered } = slugCandidates(kind, entity.name, entity.website);
    const free = (slug: string) => !owner.has(slug) || owner.get(slug) === entity.id;
    let chosen = ordered.find(free);
    for (let n = 2; !chosen; n++) if (free(numbered(n))) chosen = numbered(n);
    if (current.get(entity.id) === chosen) continue;
    // A collision suffix the entity already holds is kept while its name is unchanged:
    // its address only moves when the name itself moves.
    const held = current.get(entity.id);
    if (held && held.startsWith(`${ordered[0]}-`) && chosen !== ordered[0]) continue;
    owner.set(chosen, entity.id);
    current.set(entity.id, chosen);
    changes.push({ id: entity.id, slug: chosen });
  }
  return changes;
}

let ensured: Promise<void> | null = null;
/** The site does not run migrations, so it creates this one table if the worker has not yet. */
export function ensureSlugTable() {
  ensured ??= execute(SLUG_SCHEMA).then(() => undefined, (error) => { ensured = null; if (!/already exists/i.test(String(error))) throw error; });
  return ensured;
}

const ENTITIES: Record<SlugKind, string> = {
  company: `SELECT c.id::int AS id, c.name, c.website FROM companies c JOIN (SELECT company_id, COUNT(DISTINCT vendor_id) AS tools FROM stack_edges GROUP BY 1) e ON e.company_id = c.id
    ORDER BY (SELECT COUNT(DISTINCT source_url) FROM company_list_memberships lm WHERE lm.company_id = c.id) DESC, e.tools DESC, c.id`,
  vendor: `SELECT v.id::int AS id, COALESCE(v.stack_name, v.canonical_name) AS name, v.domain AS website FROM vendors v JOIN (SELECT vendor_id, COUNT(DISTINCT company_id) AS companies FROM stack_edges GROUP BY 1) e ON e.vendor_id = v.id
    ORDER BY e.companies DESC, v.id`,
};

/** Gives every company and vendor in the graph a current slug. Run by the worker's `slugs` job. */
export async function assignSlugs() {
  await ensureSlugTable();
  const result: Record<SlugKind, number> = { company: 0, vendor: 0 };
  for (const kind of ["company", "vendor"] as const) {
    const [entities, rows] = await Promise.all([
      query<SlugEntity>(ENTITIES[kind]),
      query<SlugRow>("SELECT slug, entity_id::int AS entity_id, current FROM stack_slugs WHERE kind = @kind", { kind }),
    ]);
    const changes = planSlugs(kind, entities, rows);
    if (!changes.length) continue;
    await withTransaction(async (client) => {
      for (const change of changes) {
        await execute("UPDATE stack_slugs SET current = FALSE WHERE kind = @kind AND entity_id = @id AND current", { kind, id: change.id }, client);
        await execute(`INSERT INTO stack_slugs (kind, slug, entity_id, current) VALUES (@kind, @slug, @id, TRUE)
          ON CONFLICT (kind, slug) DO UPDATE SET current = TRUE WHERE stack_slugs.entity_id = EXCLUDED.entity_id`, { kind, slug: change.slug, id: change.id }, client);
      }
    });
    result[kind] = changes.length;
  }
  return result;
}
