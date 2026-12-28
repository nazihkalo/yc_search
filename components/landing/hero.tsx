import type { Overview } from "../../lib/overview";
import { LandingChatPrompt } from "./chat-prompt";

function n(value: number) {
  return value.toLocaleString("en-US");
}

export function Hero({ overview }: { overview: Overview }) {
  const firstYear = overview.years[0]?.year;
  const latestBatch = overview.recentBatchNames[0];
  const rising = overview.trendingTags.slice(0, 2).map((t) => t.name);

  const suggestions = [
    latestBatch ? `What is ${latestBatch} building?` : "What is the latest YC batch building?",
    rising[0] ? `Who's building in ${rising[0]}?` : "Who's building AI agents for finance?",
    "Has anyone built software for independent pharmacies?",
  ];

  return (
    <section className="mx-auto w-full max-w-6xl px-4 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-20">
      <h1 className="max-w-4xl text-balance font-display text-[44px] leading-[1.02] tracking-[-0.015em] text-foreground sm:text-6xl lg:text-[72px]">
        Every YC company, searchable by what it actually does.
      </h1>
      <p className="mt-6 max-w-2xl text-[17px] leading-8 text-muted-foreground">
        {overview.ycCompanies > 0 ? (
          <>
            Ask in plain English and get answers that cite the actual companies:{" "}
            <span className="text-foreground">{n(overview.ycCompanies)}</span> from {overview.batchCount} batches
            {firstYear ? `, ${firstYear} to today` : ""}
            {overview.ycFounders > 0 ? (
              <>
                , with <span className="text-foreground">{n(overview.ycFounders)}</span> founders
              </>
            ) : null}
            {overview.companies > overview.ycCompanies
              ? `, plus ${n(overview.companies - overview.ycCompanies)} startups outside YC`
              : null}
            .
          </>
        ) : (
          <>Ask in plain English and get answers that cite the actual companies, from the first batch to today.</>
        )}
      </p>
      <div className="mt-9 max-w-3xl">
        <LandingChatPrompt suggestions={suggestions} />
      </div>
    </section>
  );
}
