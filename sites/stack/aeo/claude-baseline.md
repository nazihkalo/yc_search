# What Companies Use: Claude baseline (2026-12-21)

One sample per prompt. Engine: Claude (agent + web search), through `claude -p` run from an empty temp folder with only WebSearch and WebFetch allowed, no MCP servers and no CLAUDE.md. That is close to claude.ai, but not the same. All 24 discovery answers searched the web. Answers are in `answers/claude/` and scores in `results.json`. To re-run: `sites/stack/aeo/run_claude.sh`, then `score_answers.py sites/stack/aeo`.

The p06 answer began with three lines of progress narration ("The three per-company research batches are still running…"). They were removed, and the file says so at the top.

## Verdict

Claude named whatcompaniesuse.com in **0 of 24** discovery answers and cited it in none. The winners were BuiltWith, Wappalyzer, ZoomInfo, TheirStack and HG Insights. Seven questions about what a company or group of companies uses got no tool recommendation at all. In those, Claude built the answer itself from vendor case studies, subprocessor lists and engineering posts, which is the site's own method. Asked about the site by name, Claude finds and describes it correctly. It also points out real problems: conflicting tool counts, no named operator, and noisy evidence rows.

## Assumptions

- Brand: What Companies Use (whatcompaniesuse.com). It is a free, public directory of which vendors leading tech and AI companies use, with a source for every entry.
- Buyers: engineers choosing a stack, founders benchmarking, sales and GTM at infra and dev-tool vendors, and investors or analysts.
- Market: US. Engine: Claude only, one sample each, one day. Prompts: 24 discovery prompts (8 in category words, 16 in buyer words) and 5 branded ones; see `prompts.md`.

## Score (discovery prompts, one sample per prompt)

| | Category words (8) | Buyer words (16) | All (24) |
|---|---|---|---|
| Recommended | 0 | 0 | 0 |
| Named | 0 | 0 | 0 |
| whatcompaniesuse.com cited | 0 | 0 | 0 |

There's no category-vs-buyer gap to report: the site is absent from both kinds of prompt. By type, it got 0 in best (4), persona (4), alternatives (4), vs (3), price (3) and howto (6).

### Why each answer was lost

| Label | Count | Prompts |
|---|---|---|
| Not in the running | 17 | p01–p04, p08–p19, p22 |
| Open ground: no tool recommended | 7 | p05 (database AI startups use), p06 (Forbes AI 50 LLM providers), p07 (YC auth and payments), p20 (OpenAI's database), p21 (reading a subprocessor list), p23 (Notion and Linear analytics), p24 (observability at startups) |

Scoring rule for the open-ground rows: the question asks what companies use, and the answer names the products (Postgres, Stripe, Datadog…) without pointing to any lookup tool or dataset. Those products are not competitors, so the `recommended` list is empty.

## Who wins instead

Share of recommendations: BuiltWith 9.5%, Wappalyzer 8.6%, ZoomInfo 7.8%, TheirStack 6.0%, HG Insights 5.2%, StackShare 4.3%, WhatRuns 4.3%, Apollo 3.4%, webappanalyzer 3.4%, then Bloomberry, Coresignal, CRFT Lookup, urlscan.io and Hunter at 2.6% each.

Times named across the 24 answers: BuiltWith 15, Wappalyzer 13, ZoomInfo 10, TheirStack 8, HG Insights 7, StackShare 6, Bloomberry 6.

These were added to `brand.json` because they were recommended in 2 or more answers: WhatRuns, urlscan.io, CRFT Lookup, Coresignal, Netcraft, Sumble, Hunter and webappanalyzer. Free and open-source scanners (WhatWeb, webanalyze, Ingredients) were recommended twice each but aren't tracked, since they are scripts, not products. Crustdata, Datanyze and Enlyft were never recommended.

## What Claude cites

The most-cited sources were **vendor-written comparison pages** and **G2 compare pages**:

- `pipeline.zoominfo.com`: BuiltWith vs Wappalyzer (5 answers), its HG Insights review (3) and its technographic-provider list (2).
- `g2.com/compare/builtwith-vs-wappalyzer` (4), plus other G2 compare pages.
- `builtwith.com/plans` (4).
- `resources.rework.com` comparison pages (6 citations).
- `wappalyzer.com/articles/builtwith-alternative` (3).
- Bloomberry's and TheirStack's guides.

By domain: g2.com 7 answers, resources.rework.com 6, dev.to 6, supabase.com 5, techcrunch.com 5, alternativeto.net 5.

For "who uses X" questions (p08 MongoDB, p18 Snowflake, p22 Supabase), Claude cited **per-technology list pages**: `theirstack.com/en/technology/mongodb`, `bloomberry.com/data/mongodb-atlas/`, `enlyft.com/tech/products/mongodb`, `sumble.com/tech/mongodb`, `trends.builtwith.com/widgets/MongoDB` and `appsruntheworld.com`. whatcompaniesuse.com has the same kind of page (`/vendor/mongodb`, 489 companies; `/vendor/snowflake`, 495; `/vendor/supabase`, 111), but none was found or cited.

## The method is recommended, but the site isn't named

Three answers tell the reader to do by hand what the site already does:

- **p11** (backend tools BuiltWith misses): "Subprocessor lists / SOC 2 / privacy pages… the hardest signal for a company to hide" and "Vendor case studies and partner directories."
- **p19** (how to find a company's stack): search "[company] subprocessors", check the trust center, and read vendor customer stories.
- **p21** is entirely about reading subprocessor lists for vendor intel.

**p06** (Forbes AI 50 LLM providers) built a 23-company table by hand from `claude.com/customers/…`, `cloud.google.com/customers/…`, `openai.com/index/…` and the companies' subprocessor pages. That is the same evidence the site has already collected and linked.

## Branded answers (what Claude says when asked about the site)

All five answers found the site, cited `/` and `/method`, and described it correctly: free, built from subprocessor, privacy and security pages and vendor customer pages, a source for every pair, and counts that are not market share. b04 recommends it over BuiltWith "when you need a citable 'this company says it uses X'". b05 calls it "a starting point" and recommends combining it with TheirStack. b01, b03 and b05 each say Claude found nothing about the site in web search, so everything came from the site itself.

Problems the answers raised, each checked against the live site:

1. **The tool counts conflict (confirmed).** The homepage says "14,228 companies and 1,326 tools". `/method` says "74,643 company and tool pairs across 14,228 companies and 5,131 tools". b01, b03, b04 and b05 all flag it. b01 says to "treat the exact figures loosely". The 1,326 counts only categorized tools; the 5,131 includes uncategorized ones. The sitemap lists all 5,131 vendor pages, including junk names such as `/vendor/12` and `/vendor/kp` (see `site-audit.md`).
2. **No operator is named, and `/about` returns 404 (confirmed).** b01–b05 all mention it. b05 lists "Unknown operator" as a reason to trust it less.
3. **The site never says it's free.** b02: "it never explicitly states 'free'", and there's no `/pricing`. It also says nothing about an API or exports (b02, b04).
4. **Noisy evidence rows (confirmed).** b05 found a "TO CONFIRM: UK Addendum to the EU SCCs…" snippet on `/vendor/postgresql`, which is still live. It also reported a Russian-language row with form leftovers; I didn't check that one. b05 adds that `/vendor/postgresql` lists only 146 companies, "far below real-world usage", and that vendors with more case studies rank higher.
5. **Accuracy gap on the page for p20 (confirmed, from this run).** `/company/openai/database` says OpenAI "uses ClickHouse, Convex and Databricks for its database". It doesn't mention the Azure PostgreSQL primary or CockroachDB, both of which p20 found in OpenAI's own and its vendors' posts. If an engine cited this page for p20, its answer would be wrong.

## Openings (hypotheses until a re-run confirms them)

- **Open-ground "what does X use" questions (p05, p06, p07, p20, p23, p24).** Nobody owns them, and the site already has a page per company and per topic (`/company/openai/database`). These pages need to be found (Search Console and Bing aren't set up yet; see `site-audit.md`) and to be complete enough to cite (item 5 above).
- **Group-level questions** like p06 ("LLM providers of the Forbes AI 50") and p07 ("what YC startups use for auth and payments"). The cohort filters (`/category/foundational-llms?cohort=forbes_ai50`) hold this data, but they're canonicalized to the unfiltered page, so no indexable URL answers the question. A real page per cohort and category for the important pairs would match the question exactly.
- **Get onto the pages Claude cites for "alternatives" and "vs":** the G2 compare pages, the rework.com and ZoomInfo lists, AlternativeTo's BuiltWith page and the Bloomberry and TheirStack guides. Some, like G2 and AlternativeTo, accept listings. The vendor-written ones will mostly not list a competitor.
- **Fix what the branded answers flag**, since they shape any answer that does reach the site: one consistent tool count, an About page naming the operator, a line stating it's free with no account, and cleanup of junk vendors and noisy evidence snippets.

## Limits

- One engine (Claude agent + web search), one sample per prompt, one day, US.
- ChatGPT, Gemini, Perplexity, Google AI Mode and Copilot were not measured; `paste-pack.md` has the prompts.
- No samples 2 and 3 were taken for the buying-stage prompts, so every number is directional.
