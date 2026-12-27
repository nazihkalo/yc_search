# Stack intelligence

A second product on the YC Search database: which tools frontier companies use, each link backed by a public source. The site lives in `sites/stack` ("What Companies Use", whatcompaniesuse.com; the name is set in `sites/stack/brand.ts`) and shares `lib/` and the database with YC Search.

## Where the data comes from

| Stream | Source | Stored in |
| --- | --- | --- |
| Company-disclosed | Trust and subprocessor pages (existing vendor pipeline) | `company_vendors` |
| Vendor-published | Customer stories and logo walls on vendor sites | `stack_customer_evidence` |

The view `stack_edges` joins both. Only `subprocessor` and `disclosed_vendor` rows count from the first stream; detected and inferred technologies are left out.

Companies come from YC, the publisher lists already indexed, and the sources in `lib/stack/portfolios.ts` (Forbes AI 50, Cloud 100, and 17 venture portfolios). Vendors and their customer pages are listed in `lib/stack/providers.ts`.

## How crawling runs

Everything is a job in one Postgres queue (`stack_jobs`), worked by `npm run stack:worker`. Run one worker or ten; they coordinate through the database.

| Job | What it does | How often |
| --- | --- | --- |
| `source` | Reads a portfolio or ranking page and adds new companies | 7 days |
| `provider` | Reads a vendor's customer page and sitemap; stores logos, queues one `story` job per customer story | 3 days |
| `story` | Reads one story to confirm whose it is, or records that it was taken down | once, then every 120 days |
| `probe` | Finds where a vendor lists customers; reruns when a vendor page fails three times | on demand |
| `discover` | Queues vendors that three or more companies disclose but we do not crawl | daily |
| `expand` | Recursion: queues the companies with the most known tools as vendors to probe, searches again for customer pages it missed, and queues a `profile` job for companies with no description | hourly |
| `profile` | Reads a company homepage's own description | once |
| `classify` | Assigns sectors to new or newly described companies | hourly, only if something changed |
| `merge` | Folds spellings of one vendor, and renamed or duplicate companies, together for counting; queues the two checks below | hourly |
| `identity` | Follows one company's website to see where it lands today | when queued, again after 30 days |
| `anchor` | Reads one brand's website for the legal names that look like it | when queued, again after 30 days |
| `slugs` | Gives new companies and vendors a readable page address | 15 minutes |
| `pricing` | Reads a tool's public pricing pages; worked only by `npm run pricing:worker`, see [Tool prices](pricing.md) | 7 days |
| `maintain` | Re-matches held evidence and promotes customers when the company index has grown | 15 minutes, only if something changed |

Rules the queue enforces:

- **One clock per site.** `stack_domains` holds when each site may next be fetched, shared by every worker, so more workers never mean more load on one vendor (`STACK_DOMAIN_GAP_SECONDS`, default 3). A 429 pauses the whole site.
- **Leases.** A job is held for `STACK_LEASE_SECONDS` (default 300) and renewed while it runs. If a worker dies, another picks the job up; a late result from the dead worker is ignored.
- **Unchanged pages slow down.** A vendor page whose stories and logos are the same as last time is written nowhere and checked 1.5x less often each time, up to 4x its interval. Any change resets it.
- **Failures back off.** Retries double from one minute. A one-off job is abandoned after `STACK_MAX_ATTEMPTS` (5); a recurring job keeps trying daily and is reported as failing.
- **Removals are recorded.** A logo taken off a page or a story that returns 404 gets `gone_at` and stops counting, but the row is kept.

New companies reach the graph without a manual step: a `source` run, YC sync or publisher-list discovery adds them, `maintain` attaches any evidence that was waiting for them, and the existing vendor worker crawls their trust pages.

## Commands

```bash
npm run stack:worker -- --continuous --concurrency=8   # the long-running service
npm run stack:worker                                   # run everything due, then exit
npm run stack:worker -- --status                       # queue depth, lag, failures, rate-limited sites
npm run stack:worker -- --force=Pinecone,a16z          # re-read named vendors or sources now
npm run stack:companies                                # only company sources
npm run stack:customers                                # only vendor pages and stories
npm run stack:vendors -- add --name=Acme --domain=acme.dev --category=observability
npm run stack:vendors -- list --pending                # vendors waiting on a category or a customer page
npm run stack:vendors -- set --domain=acme.dev --category=devops
npm run stack:corrections                              # corrections visitors sent, oldest first
npm run stack:corrections -- accept 12                 # close one (or: reject 12)
npm run stack:dev                                      # site on http://localhost:3100
npm run test:stack                                     # set STACK_TEST_DATABASE_URL to run the database tests
```

## Matching rules

A customer named by a vendor is linked to a company only when:

1. the story page links to the company's own domain, or
2. the name matches exactly one indexed company and that company's domain is the same word (Notion at notion.so, not Meta at getmeta.ai).

Everything else is stored with a reason (`not_indexed`, `unconfirmed_name`, `ambiguous_name`, `ambiguous_domain`, `unidentified`) and stays out of the graph. A customer confirmed by domain on two or more vendors is added to the company index.

Customers that only one vendor publishes stay held by that rule. `scripts/promote-single-vendor-customers.ts` adds them in one pass, after checking each one: the domain must belong to the customer (not a shared host such as `github.io`, nor a government or university site), must not already be indexed by domain or name, and its homepage must answer on its own domain (a site that is parked, gone or redirects to another company's domain, usually an acquirer, is left out; one that blocks bots counts as live). A stored name that is only the domain label (`orbussoftware`) is replaced by the matching part of the homepage title (`Orbus Software`). It writes nothing unless given `--apply`, prints why each held domain was left out, and is safe to run again. The companies it adds are listed as "Companies named in one vendor's customer stories" (`source_kind` `vendor_stories_lists`) and are queued for scraping, embedding and vendor enrichment like any other new company.

A customer is also held when a company of the same name is already indexed under another domain or none: the index cannot tell from a name whether notion.so is the Notion at notion.com (it is) or modal.com is the 2016 YC company "Modal" (it is not). `scripts/resolve-name-clashes.ts` checks both sites. If either lands on the other's domain, or the pair is in `DOMAIN_GROUPS`, the customer's domain is recorded in `stack_company_domains` as another domain of the indexed company, and its evidence links there. If the customer's site is live on its own domain and every same-name company has its own live site elsewhere, or is marked closed (inactive, acquired) with no working site, the customer is added as a new company. Anything else stays held. It covers customers named by two or more vendors unless given `--min-vendors=1`, writes nothing without `--apply`, and re-matches evidence when it does.

No model is used, except to copy prices off pricing pages. Crawling honours robots.txt and the per-domain pacing in `lib/scrape-http.ts`.

## Deploying

Service settings live in `.railway/railway.ts`; see [Railway configuration](railway.md).

Three Railway services from this repo, all with `DATABASE_URL`:

- **Site** (`stack-site`): `npm run stack:start`. `/api/health` reports whether it is up; Railway is not set to check it.
- **Prices** (`pricing-worker`): `npm run pricing:work`; also needs `OPENAI_API_KEY`. See [Tool prices](pricing.md).
- **Worker** (`stack-worker`): `npm run stack:work`. Scale by adding replicas or raising `STACK_CONCURRENCY`; throughput is bounded by the per-site gap, not by worker count.

On Railway the three services are deployed without a per-service start command: each sets `START_SCRIPT` (`stack:start` for the site, `stack:work` for the worker, with `STACK_CONCURRENCY` for its width) and the Dockerfile runs that npm script.

No cron is needed: the worker schedules its own recurring jobs. The Dockerfile builds both Next apps. The worker logs a `stack_health` line every five minutes; alert on `failing` rising or `oldest_ready_seconds` growing past a day.

## Visit analytics

The site sends anonymous visit events to PostHog when the `stack-site` service has `POSTHOG_PROJECT_KEY` (and optionally `POSTHOG_HOST`, default `https://us.i.posthog.com`). Without a key nothing loads. The key is read at build time too, so redeploy after setting it. Code: `sites/stack/components/analytics.tsx`, helpers in `sites/stack/analytics.ts`.

Every event carries `site=whatcompaniesuse`, `$pathname` (for PostHog Web analytics), `page_type` (home, category, vendor, company, compare, versus, shortlist, find, my-stack, switches, method, other), `page_path`, and `cohort` when a list or sector filter is set. Events from anywhere but whatcompaniesuse.com, or from a development build, carry `is_test=true`; exclude them.

| Event | Meaning |
| --- | --- |
| `$pageview`, `$pageleave` | Page visits, including in-app navigation and cohort changes. Include the referring domain, search engine and UTM tags of the visit. |
| `search_opened` | The search dialog opened, `via` keyboard or button. |
| `search_result_opened` | A result picked from search, with `surface` (command or inline), `kind`, `position` and `query_length`. |
| `search_no_results`, `search_failed` | A completed search request with no hits, or a failed one. Fired per request while typing, so count people, not events. |
| `compare_company_added` | A company added from the compare page picker, with `compare_count`. |
| `correction_sent` | A correction sent, with `kind` (company or tool page) and `reason`. The message is not included. |
| `outbound_clicked` | A link off the site, with its `domain`; `source_link=true` for evidence sources. |

What is not collected: search text, full URLs, query strings, full referrer URLs, cookies (identity is kept in localStorage), person profiles, autocapture, session replay and heatmaps. PostHog adds approximate location from the IP address.

## Adding vendors and sources

- A vendor, without a deploy: `npm run stack:vendors -- add --name= --domain= --category=`. A probe finds its customer page and story prefix, then crawling starts. Pass `--url` and `--prefix` to skip the probe.
- A vendor, in code: add a row to `PROVIDERS`. Code seeds the `stack_providers` table on every worker start; an address a probe repaired is kept over the one in code.
- Discovered vendors start crawling as soon as a probe finds their customer page, but stay off the site until they have a category (`stack:vendors -- list --pending`).
- A company list: add an entry to `COMPANY_SOURCES` with a parser and a `minimum`; a run that finds fewer members is rejected so a layout change cannot empty a list.

## Recursion

Any company in the graph may itself sell to other companies. Each hour `expand` takes the companies with the most documented tools that are not yet vendors (`STACK_EXPAND_PER_RUN`, default 100) and registers them in `stack_providers` with origin `recursive`. A `probe` then looks for their customer page. If one is found, the usual `provider` and `story` jobs read it, at most `STACK_MAX_STORIES` (default 200) stories per vendor found this way. Customers named there become evidence; a customer two vendors agree on is added to the company index, and is itself picked up by a later `expand`. A company with no customer page stays a candidate.

A probe reads the homepage, follows its links to customer pages, then tries the usual addresses. For a vendor that has a category it can also fall back on the homepage itself, where only a tight row of five or more named logos counts. Vendors nobody has sorted are left out of that, because any shop or charity has images on its homepage. A search that found nothing is repeated after 30 days, or sooner when the vendor gains a category or `PROBE_VERSION` in `lib/stack/probe.ts` is raised (`STACK_REPROBE_PER_RUN`, default 100 an hour, vendors with a category first).

The trust-page side of the loop is the existing vendor worker: every company added to the index is flagged for it, and `discover` turns any vendor that three companies disclose into a vendor to crawl.

A vendor found by recursion has no tool category until it is listed in `lib/stack/found-tools.ts`, which also corrects names the crawl took from page titles. It is counted on company and vendor pages and in search, but appears in category rankings only once listed there or after `npm run stack:vendors -- set --domain=<domain> --category=<id>`, which wins over the list.

## Duplicate vendors

Trust pages spell a vendor many ways ("Anthropic, PBC", "OpenAI OpCo, LLC", "Grammarly Poland Sp z.o.o.") and the vendor pipeline stores each as its own vendor. `lib/stack/merge.ts` resolves them to one entity: `vendors.stack_merged_into` points each spelling at the vendor that stands for the group, and `stack_edges` reads through that pointer, so every count and page sees one vendor. No vendor or evidence row is rewritten, and the hourly `merge` job recomputes every decision.

The rules, in the order they are tried:

| Method | What folds | Example |
|---|---|---|
| `name` | The name, less legal forms and places, is a tracked vendor's name or alias | "Anthropic Ireland, Ltd." into Anthropic |
| `spacing` | The same name with a space moved | "Open AI" into OpenAI |
| `optional_words` | The same name less a word like Labs or AI | "Modal Labs, Inc." into Modal |
| `legal_name` | A legal entity another page names beside the product | "Functional Software" into Sentry |
| `same_key` | Spellings of a vendor that is not tracked, the most linked one standing for the group | "Grammarly Poland Sp z.o.o." into "Grammarly Inc." |
| `same_page` | A legal entity listed on the same page as its brand | "Stripe Payments Europe, Ltd." into Stripe |

A tracked vendor (in the registry, or with its own domain) is never folded away by a rule. A broader or different product is left alone ("Google Workspace", "Amazon Bedrock"), as is a product listed on its own by three or more companies ("Heroku (Salesforce)" stays Heroku). A legal form that is also a word ("AB", "SA", "Co") only counts at the end of a name, and a place only after the first word, so "AB Tasty" and "China Mobile" keep their names.

Each decision is recorded in `stack_entity_links` with its method, confidence and relation (`same`, `subsidiary` or `product_of`). A person's decision is a row with method `manual`; it always wins and the job never rewrites it:

```bash
npm run stack:entity -- merge "Linear Orbit" "Linear" --note="legal name"
npm run stack:entity -- split "Sigma AI Group LLC" --note="a different company"
npm run stack:entity -- rules "Sigma AI Group LLC"
npm run stack:entity -- list
```

Accuracy is measured, not assumed: `tests/fixtures/stack-entities.json` holds vendor names from production with reviewed labels, and `tests/stack-entities.test.ts` fails if precision on them drops below 99% or recall below 88%. Run it with `STACK_ENTITY_REPORT=1` to print both figures and the duplicates still missed. Most of those need a domain to settle, which a name alone cannot give.

## Identity settled by a website

Some questions a name cannot answer. `lib/stack/identity.ts` answers them from the websites themselves, with two queued checks. Neither uses a model.

**Companies (`identity`).** A company's website that now lands on another indexed company's site was renamed or bought: `visly.app` leads to `figma.com`, so the trust page the crawler read "on Visly" is Figma's. The check follows the website of every company with a trust page and stores where it lands in `stack_company_sites`. The hourly job then writes `stack_company_links`:

| Method | What links | Example |
|---|---|---|
| `domain` | Two rows with one name and one domain: the same company indexed twice | Replit from two lists |
| `redirect` | The website lands on another company's front page, or anywhere on it for a company marked as acquired | Visly into Figma |

`stack_edges` reads through the link, so the evidence counts for the target and the old address redirects to it. The target's page says whose evidence it includes. Landing on a platform (a LinkedIn profile, an app store page, a parked domain) links nothing.

**Vendors (`anchor`).** "Hetzner Online GmbH" may or may not be the vendor "Hetzner"; "Uber Freight" is certainly not Uber. For every name that starts with another vendor's whole name, the check reads the brand's front page and the legal pages it links to, and records in `stack_site_checks` whether the site prints that name as its legal entity: the name with its legal form, or a bare name next to a legal form or a copyright mark. A confirmed name folds with method `site`. A brand without a known domain is looked for at its name under the common endings; the proof is still the legal name printed there.

Overrides work for companies as for vendors:

```bash
npm run stack:entity -- merge "Visly" "Figma" --company --relation=acquired
npm run stack:entity -- split "Visly" --company
```

Deploy the worker before the site: the worker creates the tables the site reads.

## One entity across vendors, companies and addresses

The pieces above feed each other:

- **Customer matching** uses the company index as `indexedCompanies()` in `lib/stack/identity.ts` gives it: a company that counts as another is listed under that company, and a company whose site moved to an address that still carries its name ("thatch.ai" to "thatch.com") is listed under both. A company indexed twice no longer makes its own domain ambiguous, and a story about Visly is evidence about Figma.
- **Vendor domains**: a brand with no known domain is looked for at the one indexed company of the same name before any guessed address. A domain whose pages print the brand's legal name is saved on the vendor.
- **Names**: `vendors.stack_name` holds the name a vendor is shown under when the stored one carries a legal form ("Grammarly Inc." shows as Grammarly). A group nobody tracks takes its plainest spelling. Page addresses follow the shown name; old addresses keep redirecting.

What the rules cannot decide goes to a person:

```bash
npm run stack:entity -- review --limit=40
```

It lists look-alike names a brand's site did not confirm, companies whose site lands elsewhere with no link made, different companies at one domain, and merges made on a single page's say-so, each with the command that settles it.

## Sectors

`lib/stack/sectors.ts` gives each company up to three industry sectors (21 of them, such as Fintech or Developer Tools), from YC's industry and tags where they exist and otherwise from the company's description. Companies from portfolios arrive as a name and website, so `profile` reads the homepage's meta description first. A company that is itself a tracked vendor also gets `tool:<category>`, which is how the site answers "what do AI observability platforms use". The rules are regular expressions, not a model; raise `CLASSIFIER_VERSION` after changing them and everything is reclassified. On the site a sector is a cohort: `?cohort=sector:fintech` or `?cohort=sector:tool:llmops`.

## Categories

The 49 categories in `STACK_CATEGORIES` start from Ramp's vendor directory (ramp.com/vendors), so a ranking here can be read beside Ramp's spend-based adoption for the same category; the `ramp` field holds the matching slug. Nine are ours, where Ramp has no equivalent: LLM evals, agent tooling, application databases, data pipelines, cloud platforms, workflow engines, payments and billing, compliance, and spend/payroll/HR. A category with no evidence is hidden on the site. Renaming a category id is safe: the next `stack:customers` run reassigns every vendor.

**AI tools are grouped by what comes out of them.** LLMs, Image & Video Generation, Voice AI, AI Gateways (one connection to many models) and Model Serving & Inference are separate choices. A tool that resells other makers' models goes with what people pick it for: Higgsfield with video, OpenRouter with gateways. Trust pages call nearly all of these "AI/model provider", so that label gives no category. A tool named there stays unsorted until its site is in `FOUND_TOOLS` or, when it has none, its name is in `NAMED_TOOLS` (`lib/stack/found-tools.ts`). `NAMED_PRODUCTS` folds other names of one product together ("Bedrock", "AWS Bedrock").

**Tools with several jobs.** A tool has one main category (`vendors.stack_category`) and any number of others (`vendors.stack_also`), listed by domain in `lib/stack/also.ts` and applied whenever the worker starts. The evidence shows that a company uses a tool, not what for, so rankings, shares, category counts, list changes, rivals and the tool map use only the main category. The others put the tool under "Also do this" on the category and job pages, in that category's price comparison, among the alternatives on tool and comparison pages, and in the API (`also_in`, `also_do_this`). List a job only where the tool sells it as a product of its own. The large clouds are listed under databases, warehouses, pipelines and orchestration this way, since RDS, BigQuery and the like are recorded as use of the cloud itself.

## Search pages

Every company with a known tool has an article page, and one page per topic it has an answer for:

| Address | Question it answers |
| --- | --- |
| `/company/<slug>` | What does Cognition use? |
| `/company/<slug>/<topic>` | What database / LLM / cloud provider / AI tools does Cognition use? |

Topics are listed in `lib/stack/topics.ts`: one per category (keyed by category, so a new category does not compile without one) and a few broad ones (`ai`, `database`, `security`, ...) that gather several categories. A broad topic is offered only where it spans two of a company's categories, except `database`, which is always offered; where two addresses would show the same tools, the page names one canonical address. A topic with no tools for a company returns 404. Topic slugs are indexed addresses: add new ones freely, but do not rename a live one.

Page text comes from `lib/stack/article.ts`: sentences built from the evidence kinds, the dates last seen, and each tool's reach and category rank. No model writes them, so every sentence is one the linked sources support.

Addresses are readable slugs (`/company/cognition`, `/vendor/pinecone`), kept in `stack_slugs` and assigned by the worker's `slugs` job (`lib/stack/slugs.ts`). A slug is never given to anyone else once assigned, so an indexed address always means the same company. The first company with a name gets the bare name; a later namesake gets its domain (`mercury-ai`), then a number. A renamed company gets a new slug and its old one redirects. Until a company has a slug its page is served at the id-based address (`cognition-x638`); once it has one, that address, and any retired slug, answers with a 308 redirect. `/compare` keeps id-based tokens. To assign slugs at once after a deploy, run `npm run stack:worker -- --kinds=slugs --force`.

Nothing is generated ahead of time. Pages and `/sitemap.xml` (an index of `/sitemaps/<n>.xml`, 10,000 addresses each) are read from `stack_edges` on each request, so a new link adds or extends its pages as soon as the worker writes it. Set `SITE_URL` if the site is served anywhere other than https://whatcompaniesuse.com; canonical links and the sitemap use it. After the first deploy, submit `https://whatcompaniesuse.com/sitemap.xml` in Google Search Console.

## Decision pages

A stack is a set of jobs, and companies like the reader's have already filled them. The home page shows how much is on record (companies, tools, categories, sourced links) and maps every category with its leading tools, for a group of companies picked with one tap. The other pages open one part of the same board. Each keeps its choices in the address, so any result can be shared. Queries are in `lib/stack/tool-queries.ts`.

| Address | Question it answers |
| --- | --- |
| `/?peers=` | What do companies like mine run for each job, and what sets them apart? |
| `/versus/<tool>/<tool>` | How do the companies behind each tool differ? Without tools it lists ready-made matchups. |
| `/pricing/<category>?emails=&seats=` | What would each tool cost for the use I have in mind? |
| `/shortlist?category=&peers=` | What does one group use for one job? Without a job it returns to the board. |
| `/find?with=&without=` | Which companies use these tools, and are not known to use those? `/find/export` returns the same search as CSV, up to 2,000 rows. |
| `/my-stack?t=` | Which companies have a stack like mine, and what do they use that I don't? |
| `/switches` | Which published vendor lists dropped one tool and added another of the same kind? |

**Jobs and groups** are listed in `lib/stack/slots.ts` and `lib/stack/peers.ts`; their icons are in `sites/stack/components/icons.tsx`. `peers=` is a short name for a sector, list or founding-year range, and the older `sector=`, `list=`, `from=` and `to=` still work. `slots.ts` holds the jobs offered for tapping, matchups and the job strip; the home map covers every category in `providers.ts`. Shares on a job page are of the companies with a known tool for it, not of the whole group.

**Verdicts** (`lib/stack/verdict.ts`) are the sentences at the top of a comparison. They are fixed rules: a line about age or sector needs a gap of 15 points and 10 companies behind each tool.

**Evidence strength** (`lib/stack/freshness.ts`) labels each link strong, good or light by the kind of source, beside the month the source was last seen.

**Changes** (`lib/stack/switches.ts`) compare neighbouring snapshots of the same vendor list, including those `npm run stack:history` reads from the web archive. A change means the list changed; it does not prove one tool replaced the other. With no archived lists the page is empty and the home page does not link to it.

**Kept** (`lib/stack/kept.ts`) reads the same lists: of the companies that listed a tool about two years ago, how many still do. Shown on tool pages and in comparisons once 10 companies listed the tool.

**The tool map and rivals** (`lib/stack/tool-map.ts`) use only what companies list themselves. Customers that vendors publish are mostly large, old companies, so counting them would make a tool look more established than it is. The map (home and category pages) needs 20 companies with a known founding year per tool. Rivals ("Either, or" on `/versus`) are same-job tools found together at most 60% as often as expected among companies of similar age and list length.

**Search** (`lib/stack/search-intent.ts`) reads questions such as "clerk vs auth0" or "companies using stripe but not okta", web domains, common nicknames and small typos. It is rules only; no model is called.

**Corrections** go to the `stack_corrections` table and change nothing by themselves. Closing one with `stack:corrections` only marks it; fix the data separately. Sending is limited per visitor (10 an hour, counted in each server's memory) and to 200 a day overall.
