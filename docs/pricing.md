# Tool prices

What each tool costs, copied from its public pricing pages and put in the same units so tools can be compared. Code is in `lib/stack/pricing`; the pages are `/pricing`, `/pricing/<category>`, `/versus/...` and the pricing section of `/vendor/<tool>`.

## How a price gets here

1. **Find.** `crawl.ts` tries the vendor's usual addresses (`/pricing`, `/plans`), then links on its homepage, and follows links to one page per product, four pages at most. Tools whose prices live elsewhere are listed in `PRICING_PAGES`. A page showing fewer than two amounts is opened once in a browser. If the vendor also publishes the page as plain text (`/pricing.md`) and that copy repeats every price and adds more, such as each step of a volume slider, it is read instead. robots.txt is honoured, and a site that answers 401, 403 or 451, or asks for a bot check, is marked `blocked` and left alone. An address that leads nowhere is passed over when the homepage opens; the job fails only when nothing does.
2. **Skip.** `page.ts` hashes only the lines about prices. If the hash is the one stored, no model is called.
3. **Copy.** `extract.ts` has a small model (`PRICING_MODEL`, default `gpt-6-luna`) copy plans, usage prices and credit costs, each with the words around it. It is told to do no arithmetic.
4. **Check.** Every amount must stand in its quote, and the quote near that amount on the page. Whatever fails is dropped and recorded in `stack_pricing_pages.dropped`.
5. **Normalize.** `normalize.ts` turns plans into a price a month, monthly and yearly billing apart, and usage into each metric's unit (`metrics.ts`: 1,000 emails, 1M tokens, 1 GB). Work priced in credits is converted at the tool's own credit price and says so. A price whose unit cannot be converted with certainty keeps its printed form and is never ranked.
6. **Estimate.** `estimate.ts` finds the cheapest published plan that covers a given amount of use. When the page does not say what something costs, there is no figure. A plan sold at several volumes is kept as several plans under one name, and a stated limit beats "unlimited". `paidByUse` marks tools whose page offers pay-as-you-go before any subscription: they lead with their rate (`meterRate`), and a flat plan never stands in for a number of users.

## The calculator

`price-board.tsx` asks one question per row, each answered with a click. `compare.ts` decides what is offered, so that no click leads to an empty list:

- **One measure at a time** (`measuresFor`). Tools rarely share two, so asking for both would rule most of them out. Input and output tokens count as one. The number of logins is asked beside another measure only when it changes a price.
- **Amounts** (`amountsFor`) that at least one tool has a price for, with "Custom" for typing one.
- **Models and GPUs** (`choicesFor`) come from the stored prices, with how many tools sell each. `items.ts` groups them by maker and gives the many spellings of one model a single name; add a maker or GPU there when it shows up under "Others" or not at all.

The picks are kept in the address: `?input_tokens=100000000&output_tokens=20000000&item=claude/opus-5.6`.

## Tables

| Table | One row per |
| --- | --- |
| `stack_pricing` | vendor: `public`, `contact` (plans but no prices), `none` or `blocked`, currency, when checked and last changed |
| `stack_pricing_pages` | page read: its hash, what the model copied, what was dropped |
| `stack_pricing_plans`, `stack_pricing_rates` | current plan and usage price, printed and normalized |
| `stack_pricing_versions` | distinct set of prices a vendor has had. Rewording alone adds no row |

Prices keep the currency they are printed in. `currency.ts` converts to dollars only to rank tools, at the fixed European Central Bank rates listed there; update them and `RATES_DATE` together.

## Commands

```bash
npm run pricing:work                                 # the long-running service
npm run pricing:worker                               # everything due, then exit
npm run pricing:worker -- --vendors=Sentry,Datadog   # these now
npm run pricing:worker -- --status                   # coverage and queue
npm run pricing:worker -- --renormalize              # apply changed rules to stored pages; no crawl, no model
```

Raise `NORMALIZER_VERSION` after changing a rule in `normalize.ts`: the worker redoes stored pages at its next start. Raise `EXTRACTOR_VERSION` after changing the prompt or schema: each page is read again at its next weekly check.

## Deploying

A third service, `pricing-worker`, with `START_SCRIPT=pricing:work`, `DATABASE_URL` and `OPENAI_API_KEY`; `PRICING_CONCURRENCY` sets its width (default 6). Jobs share `stack_jobs` with the stack worker, so per-site pacing holds across both.

**Deploy `stack-worker` first.** A stack worker from before this change claims every kind of job, and would fail the pricing ones.

Pages are served by location. A worker in the United States sees dollar prices where one in Europe may see euros.
