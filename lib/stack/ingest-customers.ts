import { createHash } from "node:crypto";

import { getDomain } from "tldts";

import { execute, query, queryOne, withTransaction } from "../db";
import { persistList } from "../company-discovery/store";
import { normalizeVendorName } from "../vendor-intelligence";
import { ALSO } from "./also";
import { FOUND_NAMES, FOUND_PRODUCTS, FOUND_TOOLS, NAMED_PRODUCTS, NAMED_TOOLS, RESORTED } from "./found-tools";
import { LEGACY_CATEGORY, PROVIDERS, STACK_CATEGORIES } from "./providers";
import { enqueue } from "./queue";
import { fetchPage, sitemapUrls } from "./crawl";
import { companyResolver, customerSiteFromStory, extractCustomers, extractHomepageLogos, isStoryPrefix, nameKey, storyFromUrl, type Story } from "./extract";
import { indexedCompanies } from "./identity";

/** Registers the curated vendors and backfills categories for the rest. */
export async function syncProviders() {
  const ids = new Map<string, number>(), listed: number[] = [];
  // Categories are renamed over time; a vendor left on a retired one would vanish from the site.
  await execute("UPDATE vendors SET stack_category = NULL WHERE stack_category IS NOT NULL AND NOT (stack_category = ANY(string_to_array(@valid, ',')))", { valid: STACK_CATEGORIES.map((category) => category.id).join(",") });
  for (const provider of PROVIDERS) {
    const names = [provider.name, ...(provider.aliases ?? [])].map(normalizeVendorName).filter(Boolean);
    const matches = await query<{ id: string; normalized_name: string; domain: string | null }>(
      `SELECT id, normalized_name, domain FROM vendors WHERE domain = @domain OR normalized_name IN (${names.map((_, i) => `@n${i}`).join(", ")})`,
      { domain: provider.domain, ...Object.fromEntries(names.map((name, i) => [`n${i}`, name])) });
    const main = matches.find((row) => row.domain === provider.domain) ?? matches.find((row) => row.normalized_name === names[0]) ?? matches[0];
    listed.push(...matches.map((row) => Number(row.id)));
    if (main) {
      for (const match of matches) await execute("UPDATE vendors SET stack_category = @category WHERE id = @id", { category: provider.category, id: Number(match.id) });
      if (!main.domain) await execute("UPDATE vendors SET domain = @domain WHERE id = @id", { domain: provider.domain, id: Number(main.id) });
      ids.set(provider.name, Number(main.id));
    } else {
      const row = await queryOne<{ id: string }>(`INSERT INTO vendors (canonical_name, normalized_name, domain, category, stack_category, aliases)
        VALUES (@name, @normalized, @domain, 'other', @category, @aliases::jsonb) RETURNING id`,
      { name: provider.name, normalized: names[0], domain: provider.domain, category: provider.category, aliases: JSON.stringify(provider.aliases ?? []) });
      ids.set(provider.name, Number(row!.id));
    }
  }
  for (const provider of PROVIDERS) {
    // The registry in code seeds the table; a page address found or repaired by a probe is kept.
    await execute(`INSERT INTO stack_providers (vendor_id, name, domain, category, customers_url, case_prefix, origin)
      VALUES (@id, @name, @domain, @category, @url, @prefix, 'seed')
      ON CONFLICT (vendor_id) DO UPDATE SET name = EXCLUDED.name, category = EXCLUDED.category,
        customers_url = CASE WHEN stack_providers.repaired_at IS NULL THEN COALESCE(EXCLUDED.customers_url, stack_providers.customers_url) ELSE stack_providers.customers_url END,
        case_prefix = CASE WHEN stack_providers.repaired_at IS NULL AND EXCLUDED.customers_url IS NOT NULL THEN EXCLUDED.case_prefix ELSE stack_providers.case_prefix END`,
    { id: ids.get(provider.name)!, name: provider.name, domain: provider.domain, category: provider.category, url: provider.customersUrl ?? null, prefix: provider.casePrefix ?? null });
  }
  await syncFoundTools();
  // Vendors added at run time carry their category in the table.
  await execute("UPDATE vendors v SET stack_category = p.category FROM stack_providers p WHERE p.vendor_id = v.id AND p.origin <> 'seed' AND v.stack_category IS DISTINCT FROM p.category");
  await syncNamedTools(listed);
  for (const [legacy, category] of Object.entries(LEGACY_CATEGORY)) {
    if (category) await execute("UPDATE vendors SET stack_category = @category WHERE stack_category IS NULL AND category = @legacy", { category, legacy });
  }
  await syncOtherCategories();
  return ids;
}

/** Applies the list of tools that do more than one job. The list is the only source, so an entry taken out of it is cleared. */
async function syncOtherCategories() {
  await execute(`UPDATE vendors v SET stack_also = f.wanted FROM (
      SELECT v.id, COALESCE((SELECT array_remove(ARRAY(SELECT jsonb_array_elements_text(l.also)), v.stack_category)
        FROM jsonb_to_recordset(@list::jsonb) AS l(domain text, also jsonb)
        WHERE v.stack_category IS NOT NULL AND (l.domain = v.domain OR EXISTS (SELECT 1 FROM stack_providers p WHERE p.vendor_id = v.id AND p.domain = l.domain))
        ORDER BY (l.domain = v.domain) DESC NULLS LAST LIMIT 1), '{}') AS wanted
      FROM vendors v) f
    WHERE f.id = v.id AND v.stack_also <> f.wanted`, { list: JSON.stringify(Object.entries(ALSO).map(([domain, also]) => ({ domain, also }))) });
}

/**
 * Sorts the tools trust pages name without a site, then empties the LLM category of everything no
 * list put there: "AI/model provider" used to mean LLM, whatever the tool made.
 */
async function syncNamedTools(listed: number[]) {
  const named = JSON.stringify(Object.entries(NAMED_TOOLS).flatMap(([category, names]) => names.map((name) => ({ name: normalizeVendorName(name), category }))));
  await execute(`UPDATE vendors v SET stack_category = f.category FROM jsonb_to_recordset(@named::jsonb) AS f(name text, category text)
    WHERE v.normalized_name = f.name AND v.domain IS NULL AND v.stack_category IS DISTINCT FROM f.category`, { named });
  await execute(`UPDATE vendors v SET stack_category = NULL WHERE v.stack_category = 'foundational-llms' AND NOT (v.id = ANY(string_to_array(@listed, ',')::bigint[]))
    AND NOT EXISTS (SELECT 1 FROM stack_providers p WHERE p.vendor_id = v.id AND p.category = 'foundational-llms')
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(@named::jsonb) AS f(name text, category text) WHERE f.name = v.normalized_name AND f.category = 'foundational-llms' AND v.domain IS NULL)`,
  { named, listed: listed.join(",") });
  for (const [name, tool] of NAMED_PRODUCTS) await linkProduct("v.normalized_name = @from AND v.domain IS NULL", "(m.domain = @into OR (m.normalized_name = @name AND m.domain IS NULL))",
    { from: normalizeVendorName(name), into: tool, name: normalizeVendorName(tool) });
}

/** Counts one vendor under another from the next merge run. A link made by hand is kept. */
const linkProduct = (from: string, into: string, values: Record<string, string>) => execute(`INSERT INTO stack_entity_links (vendor_id, target_id, relation, method, confidence, note)
    SELECT DISTINCT ON (v.id) v.id, m.id, 'product_of', 'manual', 1, 'found-tools.ts' FROM vendors v, vendors m WHERE ${from} AND ${into} AND v.id <> m.id ORDER BY v.id, m.domain NULLS LAST, m.id
    ON CONFLICT (vendor_id) DO UPDATE SET target_id = EXCLUDED.target_id, relation = EXCLUDED.relation, method = 'manual', confidence = 1, note = EXCLUDED.note, decided_at = NOW()
    WHERE stack_entity_links.method <> 'manual'`, values);

/** Applies the sorted list of crawled tools. A category someone set by hand is kept. */
async function syncFoundTools() {
  for (const [domain, category] of RESORTED) await execute("UPDATE stack_providers SET category = NULL WHERE domain = @domain AND category = @category AND origin <> 'seed'", { domain, category });
  const sorted = Object.entries(FOUND_TOOLS).flatMap(([category, domains]) => domains.map((domain) => ({ domain, category })));
  await execute(`UPDATE stack_providers p SET category = f.category FROM jsonb_to_recordset(@sorted::jsonb) AS f(domain text, category text)
    WHERE p.domain = f.domain AND p.origin <> 'seed' AND p.category IS NULL`, { sorted: JSON.stringify(sorted) });
  const names = JSON.stringify(Object.entries(FOUND_NAMES).map(([domain, name]) => ({ domain, name })));
  await execute("UPDATE stack_providers p SET name = f.name FROM jsonb_to_recordset(@names::jsonb) AS f(domain text, name text) WHERE p.domain = f.domain AND p.name <> f.name", { names });
  await execute("UPDATE vendors v SET canonical_name = f.name FROM jsonb_to_recordset(@names::jsonb) AS f(domain text, name text) WHERE v.domain = f.domain AND v.canonical_name <> f.name", { names });
  for (const [site, maker] of FOUND_PRODUCTS) await linkProduct("v.domain = @site", "m.domain = @maker", { site, maker });
}

export type StoredProvider = { vendor_id: number; name: string; domain: string; category: string | null; customers_url: string | null; case_prefix: string | null; status: string; page_hash: string | null; origin: string };

export const storedProvider = (vendorId: number) => queryOne<StoredProvider>(
  "SELECT vendor_id::int AS vendor_id, name, domain, category, customers_url, case_prefix, status, page_hash, origin FROM stack_providers WHERE vendor_id = @id", { id: vendorId });

type Resolver = ReturnType<typeof companyResolver>;
const STORY_RECHECK_SECONDS = 120 * 86_400;

/**
 * Reads a vendor's customer page and sitemap. Logos are stored here; every
 * story gets its own job, so one slow or blocked story never holds up the rest
 * and a large vendor is read at the pace its site allows.
 */
export async function crawlProviderIndex(provider: StoredProvider, resolve: Resolver, maxStories = Infinity) {
  const prefix = provider.case_prefix ?? undefined;
  const page = await fetchPage(provider.customers_url!);
  // A vendor with no customer page is read from its homepage, where only a logo row counts.
  const homepage = !prefix && new URL(page.url).pathname === "/";
  const { stories: linked, logos, rejected } = homepage ? { stories: [], ...extractHomepageLogos(page.html, page.url, provider.name) } : extractCustomers(page.html, page.url, prefix, provider.name);
  const stories = new Map<string, Story>(linked.map((story) => [story.url, story]));
  if (prefix && isStoryPrefix(prefix)) for (const url of await sitemapUrls(new URL(page.url).origin, prefix)) {
    const story = storyFromUrl(new URL(url), prefix);
    if (story && !stories.has(story.url) && (!story.name || nameKey(story.name) !== nameKey(provider.name))) stories.set(story.url, story);
  }
  if (!stories.size && !logos.length && !rejected.length) throw new Error("No customers found; the page may need a browser or its layout changed");

  const hash = createHash("sha1").update([...stories.keys()].sort().join("\n")).update("\n--\n").update(logos.map((logo) => logo.key).sort().join("\n")).digest("hex");
  const changed = hash !== provider.page_hash;
  if (changed) {
    const read = new Set((await query<{ evidence_url: string }>(
      "SELECT evidence_url FROM stack_customer_evidence WHERE vendor_id = @id AND kind = 'case_study' AND detail_checked_at IS NOT NULL", { id: provider.vendor_id })).map((row) => row.evidence_url));
    await withTransaction(async (client) => {
      // A named story counts from the moment it is listed; its page later confirms the domain.
      for (const story of stories.values()) if (story.name && !read.has(story.url)) {
        const match = resolve({ kind: "case_study", key: nameKey(story.name), domain: null });
        await execute(`INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, evidence_text, company_id, resolution, confidence)
          VALUES (@vendor, 'case_study', @url, @key, @name, @text, @company, @resolution, @confidence)
          ON CONFLICT (vendor_id, kind, evidence_url, customer_key) DO UPDATE SET last_seen_at = NOW(), gone_at = NULL`,
        { vendor: provider.vendor_id, url: story.url, key: nameKey(story.slug), name: story.name, text: story.text || `${provider.name} customer story: ${story.name}`,
          company: match.companyId, resolution: match.resolution, confidence: match.confidence }, client);
      }
      for (const logo of logos) {
        const match = resolve({ kind: "logo", key: logo.key, domain: null });
        await execute(`INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, evidence_text, company_id, resolution, confidence)
          VALUES (@vendor, 'logo', @url, @key, @name, @text, @company, @resolution, @confidence)
          ON CONFLICT (vendor_id, kind, evidence_url, customer_key) DO UPDATE SET last_seen_at = NOW(), gone_at = NULL`,
        { vendor: provider.vendor_id, url: page.url, key: logo.key, name: logo.name, text: `${logo.name} is shown on ${provider.name}'s ${homepage ? "homepage" : "customer page"}`,
          company: match.companyId, resolution: match.resolution, confidence: match.confidence }, client);
      }
      // A name the reader now knows is an integration was never a customer. It is deleted,
      // not marked gone, or it would count as a customer that left.
      if (rejected.length) await execute(`DELETE FROM stack_customer_evidence WHERE vendor_id = @id AND kind = 'logo' AND evidence_url = @url
        AND customer_key = ANY(string_to_array(@keys, ','))`, { id: provider.vendor_id, url: page.url, keys: rejected.join(",") }, client);
      // A logo no longer shown stops counting. Skipped when most logos vanish at
      // once, which is a redesign or a broken parse, not that many lost customers.
      const shown = await queryOne<{ n: number }>("SELECT COUNT(*)::int AS n FROM stack_customer_evidence WHERE vendor_id = @id AND kind = 'logo' AND gone_at IS NULL", { id: provider.vendor_id }, client);
      if (logos.length && logos.length * 2 >= (shown?.n ?? 0)) {
        await execute(`UPDATE stack_customer_evidence SET gone_at = NOW() WHERE vendor_id = @id AND kind = 'logo' AND gone_at IS NULL
          AND NOT (customer_key = ANY(string_to_array(@keys, ',')))`, { id: provider.vendor_id, keys: logos.map((logo) => logo.key).join(",") }, client);
      }
    });
    const site = getDomain(new URL(page.url).hostname);
    // Named stories already count as evidence above; the cap only limits how many pages are read.
    const ordered = [...stories.values()].sort((a, b) => Number(Boolean(a.name)) - Number(Boolean(b.name))).slice(0, maxStories);
    for (const story of ordered) {
      const known = story.name ? resolve({ kind: "case_study", key: nameKey(story.name), domain: null }).companyId !== null : false;
      // Unnamed stories mean nothing until read; names we already match gain the least.
      await enqueue({ kind: "story", key: story.url, domain: site, priority: story.name ? (known ? 0 : 1) : 2, intervalSeconds: STORY_RECHECK_SECONDS,
        // A story already read is only due for its recheck, spread out so they do not all land on one day.
        delaySeconds: read.has(story.url) ? Math.round(STORY_RECHECK_SECONDS * (0.5 + Math.random() / 2)) : 0,
        payload: { vendorId: provider.vendor_id, slug: story.slug, name: story.name } });
    }
    await execute("UPDATE stack_providers SET page_hash = @hash WHERE vendor_id = @id", { hash, id: provider.vendor_id });
  }
  return { changed, stories: stories.size, logos: logos.length };
}

/** Reads one customer story to confirm whose story it is. A removed story stops counting. */
export async function crawlStory(url: string, payload: { vendorId: number; slug: string; name: string | null }, resolve: Resolver) {
  const provider = await storedProvider(payload.vendorId);
  if (!provider) return { changed: false, result: { skipped: "vendor removed" } };
  let page: { html: string; url: string };
  try { page = await fetchPage(url, 3_000_000); } catch (error) {
    if (!/^HTTP (404|410)$/.test(error instanceof Error ? error.message : "")) throw error;
    const gone = await execute("UPDATE stack_customer_evidence SET gone_at = NOW() WHERE vendor_id = @id AND kind = 'case_study' AND evidence_url = @url AND gone_at IS NULL", { id: payload.vendorId, url });
    return { changed: gone > 0, result: { gone: true } };
  }
  const key = nameKey(payload.slug);
  const previous = await queryOne<{ customer_domain: string | null; company_id: number | null; gone_at: Date | null }>(
    "SELECT customer_domain, company_id, gone_at FROM stack_customer_evidence WHERE vendor_id = @id AND kind = 'case_study' AND evidence_url = @url AND customer_key = @key", { id: payload.vendorId, url, key });
  const detail = customerSiteFromStory(page.html, page.url, payload.slug);
  const domain = detail.domain ?? previous?.customer_domain ?? null;
  const match = payload.name || domain ? resolve({ kind: "case_study", key, domain }) : { companyId: null, resolution: "unidentified", confidence: 0 };
  await execute(`INSERT INTO stack_customer_evidence
    (vendor_id, kind, evidence_url, customer_key, customer_name, customer_domain, evidence_text, company_id, resolution, confidence, detail_checked_at)
    VALUES (@vendor, 'case_study', @url, @key, @name, @domain, @text, @company, @resolution, @confidence, NOW())
    ON CONFLICT (vendor_id, kind, evidence_url, customer_key) DO UPDATE SET customer_name = EXCLUDED.customer_name, customer_domain = EXCLUDED.customer_domain,
      evidence_text = EXCLUDED.evidence_text, company_id = EXCLUDED.company_id, resolution = EXCLUDED.resolution, confidence = EXCLUDED.confidence,
      detail_checked_at = NOW(), last_seen_at = NOW(), gone_at = NULL`,
  { vendor: payload.vendorId, url, key, domain, name: payload.name ?? domain?.split(".")[0] ?? payload.slug.slice(0, 80),
    text: detail.title || `${provider.name} customer story: ${payload.name ?? payload.slug}`, company: match.companyId, resolution: match.resolution, confidence: match.confidence });
  return { changed: !previous || Boolean(previous.gone_at) || previous.customer_domain !== domain || previous.company_id !== match.companyId, result: { resolution: match.resolution } };
}

/** Re-applies identity rules to stored evidence after the company index grows. */
export async function resolveEvidence() {
  const resolve = companyResolver(await indexedCompanies());
  const rows = await query<{ id: string; kind: string; customer_name: string; customer_domain: string | null; company_id: number | null; resolution: string }>(
    "SELECT id, kind, customer_name, customer_domain, company_id, resolution FROM stack_customer_evidence WHERE resolution <> 'unidentified'");
  let changed = 0;
  await withTransaction(async (client) => {
    for (const row of rows) {
      const next = resolve({ kind: row.kind, key: nameKey(row.customer_name), domain: row.customer_domain });
      if (next.companyId === row.company_id && next.resolution === row.resolution) continue;
      await execute("UPDATE stack_customer_evidence SET company_id = @company, resolution = @resolution, confidence = @confidence WHERE id = @id",
        { company: next.companyId, resolution: next.resolution, confidence: next.confidence, id: Number(row.id) }, client);
      changed++;
    }
  });
  return { evidence: rows.length, changed };
}

export const PROMOTED_SOURCE = "vendor-stories:customers";

/**
 * Adds a customer to the company index once enough vendors publish it and at
 * least one story links to its site. Independent vendors agreeing on a name
 * plus a confirmed domain is the bar for creating a company record.
 */
export async function promoteCustomers(minimumVendors = 2) {
  const rows = await query<{ customer_name: string; customer_domain: string | null; vendor_id: string; kind: string }>(
    "SELECT customer_name, customer_domain, vendor_id, kind FROM stack_customer_evidence WHERE resolution = 'not_indexed'");
  const domains = new Map<string, { names: Map<string, number>; vendors: Set<string> }>();
  for (const row of rows) if (row.customer_domain) {
    const entry = domains.get(row.customer_domain) ?? { names: new Map(), vendors: new Set() };
    entry.names.set(row.customer_name, (entry.names.get(row.customer_name) ?? 0) + 1);
    entry.vendors.add(row.vendor_id);
    domains.set(row.customer_domain, entry);
  }
  const byName = new Map<string, string[]>();
  for (const domain of domains.keys()) { const key = nameKey(domain.split(".")[0]); byName.set(key, [...(byName.get(key) ?? []), domain]); }
  // Logos carry no domain; count one only when its name equals a single confirmed domain label.
  for (const row of rows) if (!row.customer_domain) {
    const owners = byName.get(nameKey(row.customer_name)) ?? [];
    if (owners.length === 1) domains.get(owners[0])!.vendors.add(row.vendor_id);
  }
  const members = [...domains].filter(([, entry]) => entry.vendors.size >= minimumVendors).map(([domain, entry]) => {
    const name = [...entry.names].sort((a, b) => b[1] - a[1] || Number(/[A-Z]/.test(b[0])) - Number(/[A-Z]/.test(a[0])))[0][0];
    return { name, rank: null, website: `https://${domain}`, profile_url: null, evidence: `Published as a customer by ${entry.vendors.size} vendors` };
  });
  // persistList keys members by name, so two domains sharing a name cannot both be added.
  const unique = [...new Map(members.map((item) => [nameKey(item.name), item])).values()];
  if (!unique.length) return { promoted: 0 };
  await execute("INSERT INTO company_list_sources(url, publisher, kind, discovered_from, status) VALUES (@url, 'vendor_stories', 'list', 'stack-intel', 'ok') ON CONFLICT DO NOTHING", { url: PROMOTED_SOURCE });
  const saved = await persistList(PROMOTED_SOURCE, JSON.stringify(unique), { is_company_list: true, title: "Companies named in vendor customer stories", year: null, region: null, members: unique }, "vendor_stories");
  return { promoted: saved.inserted };
}
