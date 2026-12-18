import pLimit from "p-limit";

import { getDb, query } from "../db";
import { persistList } from "../company-discovery/store";
import { fetchPage, sitemapUrls } from "./crawl";
import { indexedCompanies as identityIndex } from "./identity";
import { companyResolver, nameKey, type IndexedCompany } from "./extract";
import { dedupeMembers, memberFromDetailUrl, websiteFromDetail, type CompanySource, type Member } from "./portfolios";

const REFRESH_DAYS = 7;

// Website lookups by id need each company once, under its own address.
const indexedCompanies = () => query<IndexedCompany>("SELECT id, name, website FROM companies");

async function fillFromDetailPages(source: CompanySource, members: Member[]) {
  // A website found on an earlier run is kept, so only new entries are fetched.
  const known = new Map((await query<{ member_key: string; website: string; company_name: string }>(
    "SELECT member_key, website, company_name FROM company_list_memberships WHERE source_url = @url AND website IS NOT NULL", { url: source.url },
  )).map((row) => [row.member_key, row]));
  const limit = pLimit(4);
  let failed = 0;
  await Promise.all(members.filter((row) => !row.website && row.detailUrl).map((row) => limit(async () => {
    const previous = known.get(nameKey(row.name));
    if (previous) { row.website = previous.website; return; }
    try {
      const { html, url } = await fetchPage(row.detailUrl!, 2_000_000);
      const title = html.match(/<title[^>]*>([^<]+)/i)?.[1]?.split(/\s+[|–—-]\s+|:/)[0]?.trim();
      // The page title restores casing that the slug lost ("Hubspot", "You Com").
      if (title && nameKey(title) === nameKey(row.name)) row.name = title.replace(/&amp;/g, "&");
      row.website = websiteFromDetail(html, url, row.name);
    } catch { failed++; }
  })));
  return failed;
}

export async function importSource(source: CompanySource) {
  const { html, url } = await fetchPage(source.url, 8_000_000);
  let members = dedupeMembers(source.parse(html, url));
  if (members.length < source.minimum) throw new Error(`Only ${members.length} companies parsed, expected at least ${source.minimum}; the page layout may have changed`);
  if (source.sitemapPrefix) {
    const listed = await sitemapUrls(new URL(source.url).origin, source.sitemapPrefix);
    members = dedupeMembers([...members, ...listed.filter((item) => new URL(item).pathname.replace(/\/$/, "").length > source.sitemapPrefix!.length).map(memberFromDetailUrl)]);
  }
  const detailFailures = await fillFromDetailPages(source, members);
  // Rankings often print names only. Reuse a site we already hold when the name
  // is unique and that company owns the matching domain.
  const resolve = companyResolver(await identityIndex());
  const sites = new Map((await indexedCompanies()).map((row) => [row.id, row.website]));
  let matchedByName = 0;
  const list = members.map((row) => {
    let evidence = `Listed as ${row.name} in ${source.title}`;
    let website = row.website;
    if (!website) {
      const match = resolve({ kind: "logo", key: nameKey(row.name), domain: null });
      if (match.companyId !== null) { website = sites.get(match.companyId) ?? null; matchedByName++; evidence += "; website matched from an indexed company with the same unique name"; }
    }
    return { name: row.name, rank: row.rank, website, profile_url: null, evidence };
  });
  const db = getDb();
  await db.query(`INSERT INTO company_list_sources(url, publisher, kind, discovered_from) VALUES ($1, $2, 'list', 'stack-intel') ON CONFLICT DO NOTHING`, [source.url, source.id]);
  const saved = await persistList(source.url, JSON.stringify(list), { is_company_list: true, title: source.title, year: source.year ?? null, region: null, members: list }, source.id);
  await db.query(`UPDATE company_list_sources SET status = 'ok', attempts = 0, last_error = NULL, last_checked_at = NOW(),
    next_check_at = NOW() + make_interval(days => $2) WHERE url = $1`, [source.url, REFRESH_DAYS]);
  return { listed: members.length, withWebsite: list.filter((row) => row.website).length, matchedByName, detailFailures, ...saved };
}

/** Records a failed import so the source shows as failing next to the publisher lists. */
export async function recordSourceFailure(source: CompanySource, message: string) {
  await getDb().query(`INSERT INTO company_list_sources(url, publisher, kind, discovered_from, status, attempts, last_error, last_checked_at, next_check_at)
    VALUES ($1, $2, 'list', 'stack-intel', 'retry', 1, $3, NOW(), NOW() + INTERVAL '1 day') ON CONFLICT (url) DO UPDATE SET status = 'retry',
    attempts = company_list_sources.attempts + 1, last_error = $3, last_checked_at = NOW(), next_check_at = NOW() + INTERVAL '1 day'`, [source.url, source.id, message.slice(0, 300)]);
}
