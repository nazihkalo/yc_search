import type { PoolClient } from "pg";

import { execute, query, queryOne, withTransaction } from "../../db";
import { enqueue, type Job, type JobResult } from "../queue";
import { findPricing } from "./crawl";
import { EXTRACTOR_VERSION, extractPricing, verify, type RawExtraction } from "./extract";
import { factsOf, normalize, NORMALIZER_VERSION, offerStatus, type Offer } from "./normalize";
import { condense, priceHash } from "./page";

// Keeps published prices current. One recurring job per vendor finds its pricing
// pages, has only the changed ones read, and replaces the vendor's plans and rates.

const INTERVAL_SECONDS = 7 * 86_400;

type StoredPage = { url: string; price_hash: string; extractor_version: number; raw: RawExtraction };

/** Every tool with a category, a website and a page here gets a weekly job, the most used first. */
export async function schedulePricing(only?: string[]) {
  const vendors = await query<{ id: string; domain: string; companies: number }>(`
    SELECT v.id, v.domain, COUNT(DISTINCT e.company_id)::int AS companies FROM vendors v JOIN stack_edges e ON e.vendor_id = v.id
    WHERE v.stack_category IS NOT NULL AND v.stack_merged_into IS NULL AND COALESCE(v.domain, '') <> ''
      AND (@only::text IS NULL OR lower(v.canonical_name) = ANY(string_to_array(@only, ',')) OR lower(v.domain) = ANY(string_to_array(@only, ',')))
    GROUP BY v.id`, { only: only?.map((name) => name.toLowerCase()).join(",") ?? null });
  for (const vendor of vendors) await enqueue({ kind: "pricing", key: vendor.id, domain: vendor.domain, priority: Math.min(9, Math.floor(Math.log2(vendor.companies + 1))), intervalSeconds: INTERVAL_SECONDS }, { reset: Boolean(only) });
  return vendors.length;
}

async function writeOffer(client: PoolClient, vendorId: number, offer: Offer) {
  await execute("DELETE FROM stack_pricing_plans WHERE vendor_id = @id", { id: vendorId }, client);
  await execute("DELETE FROM stack_pricing_rates WHERE vendor_id = @id", { id: vendorId }, client);
  if (offer.plans.length) await execute(`INSERT INTO stack_pricing_plans (vendor_id, position, product, name, kind, per, per_label, monthly, yearly, starting_at, minimum_units, maximum_units, is_floor, included, highlights, quote, url)
    SELECT @id, position - 1, p->>'product', p->>'name', p->>'kind', p->>'per', p->>'perLabel', (p->>'monthly')::numeric, (p->>'yearly')::numeric, (p->>'startingAt')::boolean, (p->>'minimum')::numeric, (p->>'maximum')::numeric, (p->>'floor')::boolean, p->'included', p->'highlights', p->>'quote', p->>'url'
    FROM jsonb_array_elements(@plans::jsonb) WITH ORDINALITY AS x(p, position)`, { id: vendorId, plans: JSON.stringify(offer.plans) }, client);
  if (offer.rates.length) await execute(`INSERT INTO stack_pricing_rates (vendor_id, position, product, plan, metric, label, item, price, amount, quantity, unit, interval, over_quantity, is_main, derived, quote, url)
    SELECT @id, position - 1, r->>'product', r->>'plan', r->>'metric', r->>'label', r->>'item', (r->>'price')::numeric, (r->>'amount')::numeric, (r->>'quantity')::numeric, r->>'unit', r->>'interval', (r->>'over')::numeric, (r->>'main')::boolean, r->>'derived', r->>'quote', r->>'url'
    FROM jsonb_array_elements(@rates::jsonb) WITH ORDINALITY AS x(r, position)`, { id: vendorId, rates: JSON.stringify(offer.rates) }, client);
}

/** Stores an offer. A new history row is added only when a price fact differs from the latest one. */
export async function saveOffer(vendorId: number, status: "public" | "contact" | "none" | "blocked", url: string | null, offer: Offer) {
  const facts = factsOf(offer);
  return withTransaction(async (client) => {
    const latest = await queryOne<{ id: string; same: boolean }>("SELECT id, facts = @facts::jsonb AS same FROM stack_pricing_versions WHERE vendor_id = @id ORDER BY first_seen_at DESC, id DESC LIMIT 1 FOR UPDATE", { id: vendorId, facts: JSON.stringify(facts) }, client);
    const changed = !latest?.same;
    // The same prices seen again; the stored offer still takes any better wording or normalizing.
    const version = latest?.same
      ? await queryOne<{ id: string }>("UPDATE stack_pricing_versions SET last_seen_at = NOW(), offer = @offer::jsonb WHERE id = @version RETURNING id", { version: latest.id, offer: JSON.stringify(offer) }, client)
      : await queryOne<{ id: string }>("INSERT INTO stack_pricing_versions (vendor_id, facts, offer) VALUES (@id, @facts::jsonb, @offer::jsonb) RETURNING id", { id: vendorId, facts: JSON.stringify(facts), offer: JSON.stringify(offer) }, client);
    await writeOffer(client, vendorId, offer);
    await execute(`INSERT INTO stack_pricing (vendor_id, status, url, currency, version_id, normalizer_version) VALUES (@id, @status, @url, @currency, @version, @normalizer)
      ON CONFLICT (vendor_id) DO UPDATE SET status = EXCLUDED.status, url = EXCLUDED.url, currency = EXCLUDED.currency, version_id = EXCLUDED.version_id, normalizer_version = EXCLUDED.normalizer_version,
        checked_at = NOW(), changed_at = CASE WHEN @changed THEN NOW() ELSE stack_pricing.changed_at END`,
    { id: vendorId, status, url, currency: offer.currency, version: Number(version!.id), normalizer: NORMALIZER_VERSION, changed }, client);
    return changed;
  });
}

const EMPTY: Offer = { currency: "USD", plans: [], rates: [] };

/** The `pricing` job. */
export async function crawlPricing(job: Job): Promise<JobResult> {
  const id = Number(job.key);
  const vendor = await queryOne<{ name: string; domain: string | null; merged: string | null }>("SELECT COALESCE(stack_name, canonical_name) AS name, domain, stack_merged_into AS merged FROM vendors WHERE id = @id", { id });
  if (!vendor?.domain || vendor.merged) return { changed: false, result: { skipped: "vendor merged or without a site" } };
  const stored = await query<StoredPage>("SELECT url, price_hash, extractor_version, raw FROM stack_pricing_pages WHERE vendor_id = @id ORDER BY position", { id });
  const before = await queryOne<{ status: string }>("SELECT status FROM stack_pricing WHERE vendor_id = @id", { id });

  const found = await findPricing({ domain: vendor.domain, known: stored.map((page) => page.url) });
  // Prices that were there last week are more likely behind a hiccup than gone: look again before believing it.
  const vanished = (what: string) => { if (before?.status === "public" && job.attempts < 3) throw new Error(what); };
  if (!found.pages.length) {
    vanished(found.blocked ? "Pricing page now refuses crawlers" : "Pricing page not found any more");
    // What was read before a site closed its door stays, with the date it was read.
    if (found.blocked && before?.status === "public") return { changed: false, result: { status: "blocked", kept: true } };
    return { changed: await saveOffer(id, found.blocked ? "blocked" : "none", null, EMPTY), result: { status: found.blocked ? "blocked" : "none" } };
  }

  let calls = 0, dropped = 0; const usage = { input: 0, output: 0 };
  const read = await Promise.all(found.pages.map(async (page, position) => {
    const hash = priceHash(page.lines), old = stored.find((item) => item.url === page.url);
    if (old && old.price_hash === hash && old.extractor_version === EXTRACTOR_VERSION) {
      await execute("UPDATE stack_pricing_pages SET seen_at = NOW(), position = @position WHERE vendor_id = @id AND url = @url", { id, url: page.url, position });
      return { url: page.url, raw: old.raw };
    }
    const text = condense(page.lines);
    const answer = await extractPricing({ vendor: vendor.name, url: page.url, text });
    const checked = verify(answer.raw, text);
    calls++; dropped += checked.dropped.length; usage.input += answer.usage.input; usage.output += answer.usage.output;
    await execute(`INSERT INTO stack_pricing_pages (vendor_id, url, position, price_hash, extractor_version, model, raw, dropped, rendered) VALUES (@id, @url, @position, @hash, @version, @model, @raw::jsonb, @dropped::jsonb, @rendered)
      ON CONFLICT (vendor_id, url) DO UPDATE SET position = EXCLUDED.position, price_hash = EXCLUDED.price_hash, extractor_version = EXCLUDED.extractor_version, model = EXCLUDED.model, raw = EXCLUDED.raw, dropped = EXCLUDED.dropped, rendered = EXCLUDED.rendered, read_at = NOW(), seen_at = NOW()`,
    { id, url: page.url, position, hash, version: EXTRACTOR_VERSION, model: answer.model, raw: JSON.stringify(checked.kept), dropped: JSON.stringify(checked.dropped), rendered: page.rendered });
    return { url: page.url, raw: checked.kept };
  }));
  const offer = normalize(read), status = offerStatus(offer);
  if (status === "none") vanished("Pricing page no longer states any price");
  const changed = await saveOffer(id, status, read[0].url, offer);
  await execute("DELETE FROM stack_pricing_pages WHERE vendor_id = @id AND NOT (url = ANY(ARRAY(SELECT jsonb_array_elements_text(@urls::jsonb))))", { id, urls: JSON.stringify(read.map((page) => page.url)) });
  return { changed, result: { status, name: vendor.name, pages: read.length, calls, dropped, plans: offer.plans.length, rates: offer.rates.length, ...usage } };
}

/** Re-applies normalize.ts to stored pages after its rules change. No fetches, no model calls. */
export async function renormalize() {
  const rows = await query<{ vendor_id: string; url: string; raw: RawExtraction }>(`SELECT p.vendor_id, p.url, p.raw FROM stack_pricing_pages p JOIN stack_pricing s ON s.vendor_id = p.vendor_id
    WHERE s.normalizer_version < @version ORDER BY p.vendor_id, p.position`, { version: NORMALIZER_VERSION });
  const vendors = new Map<number, { url: string; raw: RawExtraction }[]>();
  for (const row of rows) vendors.set(Number(row.vendor_id), [...(vendors.get(Number(row.vendor_id)) ?? []), { url: row.url, raw: row.raw }]);
  for (const [id, pages] of vendors) {
    const offer = normalize(pages);
    // A rule change is ours, not the vendor's: the latest history row is rewritten, no new one is added.
    await withTransaction(async (client) => {
      await writeOffer(client, id, offer);
      await execute("UPDATE stack_pricing_versions SET facts = @facts::jsonb, offer = @offer::jsonb WHERE id = (SELECT version_id FROM stack_pricing WHERE vendor_id = @id)", { id, facts: JSON.stringify(factsOf(offer)), offer: JSON.stringify(offer) }, client);
      await execute("UPDATE stack_pricing SET status = @status, currency = @currency, normalizer_version = @version WHERE vendor_id = @id", { id, status: offerStatus(offer), currency: offer.currency, version: NORMALIZER_VERSION }, client);
    });
  }
  return vendors.size;
}
