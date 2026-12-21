# YC Search: Claude baseline (2026-12-21)

One sample per prompt. Engine: Claude, through `claude -p` run from an empty folder with web search on, no MCP servers and no CLAUDE.md. All 24 discovery answers searched the web. Answers are in `answers/claude/` and scores in `results.json`. To re-run: `aeo/run_claude.sh`, then `score_answers.py aeo`.

## Score

| | Category words (8) | Buyer words (16) | All (24) |
|---|---|---|---|
| YC Search recommended | 0 | 0 | 0 |
| YC Search named | 0 | 0 | 0 |
| ycsearch.com cited | 0 | 0 | 0 |

There's no category-vs-buyer gap to report yet: YC Search is absent on both kinds of prompt.

Why each discovery answer was lost:

| Label | Count | Prompts |
|---|---|---|
| Not in the running | 21 | everything else |
| Open ground: no vendor recommended | 3 | p08 (picking a YC startup to join), p21 (YC startups selling to pharmacies), p22 (the tech stack YC startups use) |

## Who wins instead (share of recommendations)

YC Startup Directory 13%, Crunchbase 10%, ExploreYC 10%, Apify 7%, yc-oss API 7%, Dealroom 6%, PitchBook 5%. Then YC Has It, YC Founder Directory, Crustdata, Harmonic, Tracxn and VCBacked at about 4% each.

New competitors added to `brand.json` because they were recommended in 2 or more answers: yc-oss API, Apify, Crustdata, VCBacked, Dealroom, PitchBook, Tracxn, YC Founder Directory.

## What Claude cites

Product Hunt (10 answers), GitHub (9), dev.to (8), apify.com (13 citation links), crustdata.com, vcbacked.co, and blog.brightcoding.dev. The YC-specific tools that do get picked (ExploreYC, YC Has It, YC Company Explorer) are cited through their **Product Hunt listings**. The yc-oss API wins through its **GitHub repo** and dev.to write-ups. Crustdata wins p24 with a programmatic page per prior employer (`/tools/yc-companies/founders-from/stripe`).

## Branded answers (what Claude says about YC Search when asked directly)

All five answers find ycsearch.com and describe it mostly correctly: an independent project, free during beta, plain-English search, profiles with founders, tech stack and similar companies, refreshed nightly. b04 also finds and cites the GitHub repo.

Problems to correct:

1. **Fixed 2026-12-21 in nazihkalo/yc_search#75:** the hero now reads "6,466 YC companies and 10,240 founders" and gives the 14,514 startups outside YC separately. **The company count read as wrong.** The homepage says "Every YC company…" followed by "20,976 companies and 10,240 founders from 51 batches". YC lists about 6,400 launched companies. b04 tells readers to "treat its headline totals with some skepticism." The 20,976 likely includes the imported non-YC companies, so the hero should count YC companies only, or say what else is included.
2. **Whether an account is needed is unclear.** b04 says sign-up is required. b03 and b05 say search works without an account. A one-line statement on the homepage would settle it.
3. **There's no pricing page.** `/pricing` returns 404, so b02 can only say "free while in beta" with no detail. A short pricing or FAQ page would give it something to cite.
4. **The domain's history.** b01 and b04 mention a 2007 Hacker News search tool at the same domain. That's harmless, and nothing needs to change.

## Openings this points to (hypotheses until a re-run confirms them)

- **p21 and p22 are open ground that only YC Search's data answers well.** Nobody owns "YC startups selling to X" lists or "what stack do YC startups use." The vendor and stack data already exists, so publishing pages built for these questions (for example "Tech stack of YC startups, by batch" or "YC startups selling to pharmacies") has no competitor to beat.
- **p24 (YC founders who worked at Stripe):** Crustdata wins with one page per employer. Founder pages already hold prior employers if they're enriched, so `/founders/from/stripe`-style list pages would compete directly.
- **p23 (how many YC dev-tools companies, by batch):** DevHunt and FounderTrace win with count tables. `/tags/developer-tools` and the industry pages could lead with a per-batch count table.
- **CLAIM:** list YC Search on Product Hunt. That's where Claude finds every YC-search tool it recommends.
- **EARN:** get YC Search into the dev.to, Medium and GitHub "awesome" lists that cite yc-oss and the Apify actors.
