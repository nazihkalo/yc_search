# What Companies Use: ChatGPT paste pack (2026-12-21)

How to collect (about an hour for one engine):

1. Use the ChatGPT app or chatgpt.com, logged in, not the API.
2. Open a **Temporary Chat** for every prompt, so your history and memory don't change the answer.
3. Paste the prompt exactly as written. Don't add context.
4. Copy the answer with ChatGPT's copy button (it keeps the links). Save it as `sites/stack/aeo/answers/chatgpt/<id>.md`, for example `sites/stack/aeo/answers/chatgpt/p07.md`.
5. For the 10 prompts closest to buying (marked ★: alternatives, vs and price), run each twice more, each in a fresh Temporary Chat. Save them under the same file name in `sites/stack/aeo/answers-s2/chatgpt/` and `sites/stack/aeo/answers-s3/chatgpt/`. One answer is a sample; three show how stable it is.
6. Optional, same steps: Perplexity → `answers/perplexity/`, Google AI Mode → `answers/aimode/` (also save the AI Overview, if one appears, to `answers/aioverview/`), Gemini → `answers/gemini/`, Copilot → `answers/copilot/`.

7. Then score: `python3 ~/.claude/plugins/marketplaces/jam/skills/openaeo/scripts/score_answers.py sites/stack/aeo`.

Branded prompts (b01–b05) only check what AI gets wrong about What Companies Use. They are not scored.

## p01

```
best tool to look up a company's tech stack
```

## p02

```
best technographics data provider for B2B sales
```

## p03

```
how can i see which databases and cloud tools big startups actually use
```

## p04

```
where can i see what tools top AI startups use, with sources
```

## p05

```
what database do most AI startups use
```

## p06

```
which LLM providers do Forbes AI 50 companies use
```

## p07

```
what do Y Combinator startups use for auth and payments
```

## p08

```
i sell a database product, how do i find companies currently using MongoDB
```

## p09 ★

```
alternatives to BuiltWith
```

## p10 ★

```
alternatives to StackShare
```

## p11 ★

```
BuiltWith only shows website tech, what can show backend tools like databases and data warehouses
```

## p12 ★

```
Wappalyzer alternatives for finding a company's infrastructure
```

## p13 ★

```
BuiltWith vs Wappalyzer
```

## p14 ★

```
StackShare vs BuiltWith for researching what tools companies use
```

## p15 ★

```
HG Insights vs ZoomInfo technographics
```

## p16 ★

```
free tech stack lookup tool
```

## p17 ★

```
how much does BuiltWith cost and is there a free way to get the same data
```

## p18 ★

```
cheapest way to get a list of companies that use Snowflake
```

## p19

```
how do i find out what tech stack a company uses
```

## p20

```
what database does OpenAI use
```

## p21

```
how do i find out which vendors a company uses from its subprocessor list
```

## p22

```
how do i see which companies use Supabase
```

## p23

```
what tools do companies like Notion and Linear use for analytics
```

## p24

```
which observability tools do fast-growing startups use, Datadog or something else
```

## b01

```
what is whatcompaniesuse.com
```

## b02

```
is What Companies Use free
```

## b03

```
where does whatcompaniesuse.com get its data
```

## b04

```
What Companies Use vs BuiltWith
```

## b05

```
is whatcompaniesuse.com good for finding which startups use a specific database
```
