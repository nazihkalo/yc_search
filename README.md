# YC Search

Live app: [ycsearch-production.up.railway.app](https://ycsearch-production.up.railway.app)

## Demo

https://github.com/user-attachments/assets/f47b288e-c32e-4899-932d-ecf423372088

The full source for the tour (HyperFrames composition + script + storyboard + narration pipeline) lives in [`video/`](./video/). See [`video/HANDOFF.md`](./video/HANDOFF.md).

## Features

A full Next.js app for:

- ingesting YC company data from `yc-oss/api`
- scraping each company website with Crawl4AI
- storing metadata + scrape snapshots + embeddings in Postgres
- searching with both faceted keyword search and semantic search
- a public Explore page (`/explore`, no account) where every chart and count is a filter
- visual analytics by batch over time with optional stacked color-by tags/industries
- vendor discovery from public disclosures, with durable crawl jobs and evidence history

## Stack

- Next.js (App Router, TypeScript, Tailwind)
- PostgreSQL via `pg`
- Crawl4AI (Python runtime) for website scraping
- OpenAI embeddings (`text-embedding-3-small`) for semantic ranking

## Product analytics

See [PostHog setup, event definitions, and dashboard recipes](docs/analytics.md).

## Environment

Copy `.env.example` to `.env` (or let `make setup` do it) and set:

```bash
OPENAI_API_KEY=...
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/yc_search
# SYNC_TOKEN=your-shared-secret-for-api-sync
# SQLITE_IMPORT_PATH=./data/yc_search.sqlite
# SYNC_SCRAPE_LIMIT=25
# SYNC_EMBED_LIMIT=50
# CRAWL4AI_PYTHON_BIN=python3
# CRAWL4AI_PAGE_TIMEOUT_MS=35000
```

## Setup (recommended)

Use `uv` + `make` for seamless local bootstrap:

```bash
make setup
```

What `make setup` does:

- installs Node deps (`npm install`)
- creates `.venv` via `uv`
- installs Python deps from `requirements-crawl4ai.txt`
- runs `python -m crawl4ai.install`
- installs Playwright Chromium browser binaries
- creates `.env` from `.env.example` (if missing)
- ensures `.env` has `CRAWL4AI_PYTHON_BIN=.venv/bin/python`

If you prefer manual Python setup:

```bash
uv venv .venv
uv pip install --python .venv/bin/python -r requirements-crawl4ai.txt
.venv/bin/python -m crawl4ai.install
.venv/bin/python -m playwright install chromium
```

Quick verification:

```bash
make doctor
```

## Run

Install deps:

```bash
npm install
```

Start app:

```bash
npm run dev
```

Open `http://localhost:3000`.

## Data Pipeline

Run full pipeline:

```bash
npm run sync:all
```

Or run in steps:

```bash
npm run db:migrate
npm run sync:yc
npm run sync:scrape
npm run sync:embed
```

Run the bounded incremental job used by Railway cron:

```bash
npm run sync:incremental
```

Scrape all companies in one large pass (Crawl4AI):

```bash
npm run sync:scrape -- --limit=20000
```

Or explicit full refresh flow:

```bash
npm run db:migrate
npm run sync:yc
npm run sync:scrape -- --limit=20000
npm run sync:embed -- --limit=20000
```

Targeted sample run (random 2026 companies):

```bash
npm run test:crawl4ai:sample
# optional:
# npm run test:crawl4ai:sample -- --limit=2
```

### Founder profiles (YC pages only)

Founder data comes only from Y Combinator's own company pages. No third-party people data is used.

```bash
# Headshots, YC user ids, former founders, primary partner, launches, company photos and
# "Hear from the founders" answers. Polite by default: 2 pages in flight with a 750 ms pause.
npm run sync:yc-extras -- --limit=500 [--company-id=123] [--stale-days=30]

# Work history, education, current role and a short summary, extracted from the YC bio and
# launch posts with OpenAI (FOUNDER_EXTRACTION_MODEL, default gpt-6-luna, ~$0.0004 per founder).
# Incremental and capped: unchanged inputs are skipped; stops at --max-dollars.
npm run sync:founders:backgrounds -- --limit=200 --max-dollars=1 [--dry-run]
```

YC serves images through signed S3 URLs that expire after an hour, so the extras sync downloads
them right away, stores them as WebP in `stored_images` and serves them from `/api/images/...`.
The YC page scrape job also saves extras whenever it re-scrapes a company. Every extracted
experience keeps the verbatim quote that supports it (`founder_experiences.evidence_quote`), and
each LLM call is logged with tokens and cost in `founder_extraction_runs`. The nightly job runs
background extraction only when `SYNC_FOUNDER_BACKGROUND_LIMIT` is set (cap per run:
`SYNC_FOUNDER_BACKGROUND_MAX_DOLLARS`, default $0.50).

### Incremental behavior

- `sync:yc` upserts YC data and marks only changed/new companies for scrape/embed.
- `sync:scrape` scrapes only rows with `needs_scrape = 1` and writes snapshots with `source='crawl4ai'`.
- `sync:embed` embeds only rows with `needs_embed = 1` and skips unchanged content hashes.

This keeps scraping and embedding one-time unless company data/content changes.

The daily sync scrapes and embeds at most `SYNC_SCRAPE_LIMIT` and `SYNC_EMBED_LIMIT` companies
per run. To keep up with large imports, run the scrape worker instead
(`npm run scrape:worker -- --continuous`, Railway config in `.railway/railway.ts`) and set
`SCRAPE_DEDICATED_WORKER=1` on the sync service, which then leaves website scrapes and embeddings
to the worker. Run one replica: the worker does not claim rows, so two would scrape the same
companies. It takes companies never tried first, retries a failed site after 20 hours, embeds a
company only once its first scrape has been tried, and scrapes `SCRAPE_WORKER_CONCURRENCY`
(default 8) sites at a time. Unset the flag before stopping the worker.

The scrape worker also looks up founding years for new companies: Wikidata first (free), then the
company's own site read by `SITE_FACTS_MODEL` (paid, up to `--facts-batch`, default 200, companies per
round). A rate-limited site is waited out or put back in the queue, never marked as checked. To clear
a large backlog faster, run both by hand with more companies at a time, in this order:

```bash
npx tsx scripts/backfill-free-company-facts.ts --founded --wikidata-only
npx tsx scripts/extract-site-facts.ts --write --concurrency 32
```

It also reads the homepage of every company that is not from YC, up to `--profile-batch` (default 200) per
round, for what the company states about itself: a description, location, founding year, social accounts
and careers page. This uses plain HTTP requests, with no model and no paid service. The facts are kept in
`company_site_profiles`; a description also fills an empty `one_liner`, and a founding year is used only
when Wikidata has none. A site is read again after 180 days, and one that fails is retried after a day,
then after twice as long each time. To run it by hand:

```bash
npx tsx scripts/check-site-profiles.ts --limit 1000 --concurrency 24
```

The domain-age pass (`--founded` without `--wikidata-only`) stays manual: it is slow, both services it
asks throttle, and it found a year for only about 9% of companies.

### Migrating existing SQLite data

If you already have local SQLite data, import it into Postgres once:

```bash
npm run db:import:sqlite
# or:
# npm run db:import:sqlite -- --from=/absolute/path/to/yc_search.sqlite
```

## API Endpoints

- `GET /api/facets` -> available tags, industries, years, stages, regions
- `GET /api/search` -> keyword + faceted search
- `GET /api/semantic-search` -> semantic search over precomputed embeddings
- `POST /api/chat` -> chat QA over semantic company retrieval + Crawl4AI snapshot context
- `GET /api/analytics` -> filtered batch chart data, optional stacked category series
- `GET /api/graph` -> 3D force-graph data (filter-scoped for dashboard, or `?focusId=<id>` for a company-centred neighborhood)
- `POST /api/sync` -> runs one bounded incremental sync (optional token auth via `Authorization: Bearer <SYNC_TOKEN>`)
- `GET /api/sync/status` -> latest sync run, backlog counts, and sync timestamps

## Frontend behavior

- Result cards show a small company logo to the left of the name (when available).
- Clicking a tag or industry chip on a company card toggles that value in the filter sidebar.
- The `Analytics` tab uses the current query/filters and draws bars by batch over time.
- In `Analytics`, `Color by` supports:
  - `none` (single bar per batch)
  - `tags` (stacked bars by top tags + `Other`)
  - `industries` (stacked bars by top industries + `Other`)
- Each company detail page includes an embedded 3D force-graph of the 40 most semantically similar companies, sharing the same renderer used by the dashboard's companion graph pane. The focus company is highlighted with a glowing halo.
- Each company detail page shows a Crawl4AI website snapshot section with:
  - extracted description
  - extracted URLs
  - full markdown (expand/collapse)
- Search dashboard includes an **Ask YC Chat** panel:
  - asks natural-language questions over semantic company retrieval
  - uses YC metadata plus Crawl4AI snapshot content
  - returns answer text with cited company links and extracted URLs/socials

## Notes

- Semantic search requires `OPENAI_API_KEY`.
- Crawl4AI requires a working Python env where `crawl4ai` is installed.
- The app now expects `DATABASE_URL` for Postgres.
- `better-sqlite3` remains as a dev-only dependency for one-off imports.

## Railway deployment

For the dedicated vendor worker, fixed-cohort pilot, and retry/refresh settings, see [Operate the vendor pipeline](docs/vendor-pipeline.md).

This repo is configured for Railway via `Dockerfile` + `.railway/railway.ts`. See [Railway configuration](docs/railway.md) before changing a service.

Recommended Railway setup:

1. Add a dedicated Railway Postgres service.
2. Set env vars on the web service:
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `OPENAI_API_KEY=...`
   - `CRAWL4AI_PAGE_TIMEOUT_MS=35000` (optional)
   - `SYNC_TOKEN=...` (optional, for manual API-triggered sync)
3. Deploy the web service with boot command:
   - `npm run db:migrate && npm run start`
4. If migrating existing local data, run the one-off import against the new Postgres DB:
   - `npm run db:import:sqlite`
5. Add a second Railway service from the same repo for background sync:
   - command: `npm run db:migrate && npm run sync:incremental`
   - cron: `*/30 * * * *`
6. Set cron-worker env vars:
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `OPENAI_API_KEY=...`
   - `SYNC_SCRAPE_LIMIT=25`
   - `SYNC_EMBED_LIMIT=50`

Observability:

- use Railway Observability for logs/CPU/RAM on `web` and `sync-worker`
- use `GET /api/sync/status` for the latest run plus pending scrape/embed backlog

Company list discovery runs independently with `npm run discover:companies`. See [the discovery runbook](docs/company-discovery.md) for LinkedIn/CNBC/Fortune/Forbes sources, historical searches, evidence and identity rules, and the daily Railway cron configuration.

For shared browser sessions, rate-limit handling, and the optional residential proxy comparison, see [scraping operations](docs/scraping.md).
