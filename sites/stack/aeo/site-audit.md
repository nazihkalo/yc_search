# Site audit: whatcompaniesuse.com (2026-12-21)

Sources: OpenAEO `scripts/site_check.py whatcompaniesuse.com --crawl 40` (output in `site-check.json`), then `curl` with a Googlebot user agent and the page code in `sites/stack/`. Requests came from one laptop IP on one day.

## Confirmed (seen in a request or in the code)

### Serious

1. **The homepage sometimes doesn't load.** Between about 14:00 and 14:10 local time, `GET /` failed 4 times in a row: three timed out at 30, 110 and 120 s, and one (Googlebot UA) returned Railway's `upstream error`. `/method` also timed out once at 30 s. During those minutes `robots.txt` (0.5 s), `/api/health` (0.9 s) and `/sitemap.xml` (1.2 s) answered normally, so the app process was up. About 15 minutes later `/` answered 200 in 0.8 s three times, and the full site check passed. A crawler that arrives in a window like that gets an error from the homepage.
2. **Every page queries the database on every request, with nothing cached.** Every page and the sitemap are `export const dynamic = "force-dynamic"`, and nothing is cached across requests (`react` `cache()` only removes duplicates within one request). The homepage runs `getCohorts()` (4 aggregates over the whole `stack_edges` view), `getVendors()` and `getMostDocumented()` on each hit. Measured times with 10 requests in flight at once: company pages 11–12 s, category 10 s, `/method` 10.6 s, vendor 16 s, and even a 404 for a made-up vendor took 11 s. Run one at a time, the homepage took 0.8 s. Slow, variable answers reduce how much Google crawls, and an AI user-fetcher (ChatGPT-User, Claude-User) gives up on a page that takes 10 s or more.
3. **Vendor pages are very heavy.** `/vendor/cloudflare` is 4.23 MB of HTML. 3.95 MB of that is `<script>` (the React Server Components payload: every company row with its evidence goes into the client `CompanyFilter`), and only about 40 k characters are readable text.

### Gaps in metadata

4. **There is no site-level JSON-LD.** The homepage has no `Organization` or `WebSite` schema (site_check problem 1).
5. **Vendor and category pages have no JSON-LD.** Company and company-topic pages have `FAQPage` and `BreadcrumbList`; `/vendor/*` and `/category/*` have neither. Those are the pages that answer "who uses X" and "which X do companies use", the closest match to the prompt set.
6. **`/method` has no canonical tag** (site_check problem 4). `/compare` has none either. It is disallowed in robots.txt, so that one matters little.
7. **There is no `/llms.txt`** (404).

### Working correctly

- robots.txt allows `/` for every agent, disallows `/api/` and `/compare`, and lists the sitemap. None of the 15 AI and search crawler UAs the script tried was blocked or challenged (DNS-only Cloudflare, `server: railway-hikari`).
- The sitemap index has 7 parts and 66,280 URLs. All but 2 have `lastmod`, across 20 distinct dates, the newest 2026-12-21. These are real last-seen dates, not "today" on every page.
- Company, topic, vendor and category pages have their own `<title>`, meta description, canonical and OG tags. Company pages read "What Lovable uses: tech stack and tools"; topic pages read "What database does Lovable use?", with a direct answer in the description.
- Unknown paths and records return **404 with `noindex`**: `/does-not-exist`, `/company/zzz-not-real`, `/vendor/zzz-not-real-99999999` and `/category/zzz` all do.
- `www` → apex is a 308, `http` → `https` is a 301, and a trailing slash is a 308 to the URL without it. Cohort views (`?cohort=yc`) are canonical to the unfiltered page.
- The text is in the raw HTML (server-rendered): 7.1 k characters on the homepage, 4–40 k on content pages.
- No page is behind a login. There is no sign-in, paywall or pricing; the site is free and public. `/pricing` returns 404, which is correct because there is no pricing.

## Not confirmed yet (hypotheses)

- **Why the homepage timed out.** It fits the database being busy (for example, `stack-worker` or `vendor-worker` writing at the same time), with no cache to fall back on. I could not check this: auto mode blocked reading the prod database URL from Railway, so I have no `pg_stat_activity` or query timings. The code-side fix below (cache the aggregate queries) helps whatever the cause.
- **Junk vendor names are being indexed as pages.** The crawl reached `/vendor/12` ("Who uses 12"), `/vendor/kp`, `/vendor/guide` and `/vendor/crunched-vs-claude` ("Crunched Vs Claude"). These look like extraction errors, not real vendors. If there are many of them, Google may judge them thin or low-quality pages and hold back crawling the rest of the site. How many such vendors exist needs a database query, and fixing them belongs in the vendor pipeline. It is a follow-up, not part of this PR.
- **Search Console and Bing.** These are not set up for this domain. Search Console needs a DNS TXT record on Cloudflare, which waits on the user's go-ahead. Until then, nobody can see indexing status, coverage errors or crawl stats.

## Fix plan (this PR)

| # | Fix | Addresses |
|---|---|---|
| 1 | Cache the expensive aggregate queries for a few minutes, keyed by their arguments, so a busy database stalls at most one request per window. Covers cohorts, homepage vendor lists, most documented, category counts and the method coverage figures. | 1, 2 |
| 2 | Add `Organization` + `WebSite` JSON-LD on the homepage | 4 |
| 3 | Add `ItemList` + `BreadcrumbList` JSON-LD on category pages, and `BreadcrumbList` + an `ItemList` of the top companies on vendor pages | 5 |
| 4 | Canonical tags for `/method` and `/compare` | 6 |
| 5 | `/llms.txt`: what the site is, how the data is sourced, and the main entry points | 7 |

Left out of this PR: the vendor page payload (3), which needs a change to how `CompanyFilter` receives its rows and deserves its own PR, and the junk-vendor cleanup, which is pipeline work.
