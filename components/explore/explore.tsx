"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Dialog } from "radix-ui";
import { Search, SlidersHorizontal, X } from "lucide-react";

import { captureEvent } from "../../lib/analytics/client";
import { askable, type StatKey, STATS } from "../../lib/explore-ask";
import {
  activeFilters, COMPARE_KEYS, type CompareKey, type ExploreData, type ExplorePayload, type ExploreState, KEY_LABEL, type Logo, type LogoRow,
  noFilters, readLogos, readPayload, readState, select, type Sort, SORTS, starterQuestions, startState, summarize, toggleFilter, writeState,
} from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { Ask } from "./ask";
import { Compare } from "./compare";
import { CompanyList } from "./company-list";
import { CompanyPanel } from "./company-panel";
import { Facets } from "./facets";
import { buttonClass, ExploreProvider, type ExploreView, fmt, HoverTip, percent, plural, quietClass, selectClass, useExplore } from "./shared";
import { Years } from "./years";

// Kept while the site is open, so coming back from a company's page shows the list at once.
let kept: ExploreData | null = null;
let keptLogos: Map<number, Logo> | null = null;

async function load<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json() as Promise<T>;
}

type Totals = { companies: number; firstYear: number | null } | null;

export function Explore({ totals }: { totals: Totals }) {
  const [data, setData] = useState(() => kept);
  const [logos, setLogos] = useState(() => keptLogos);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (kept) return;
    let gone = false;
    load<ExplorePayload>("/api/explore")
      .then((payload) => {
        kept = readPayload(payload);
        if (!gone) setData(kept);
        return load<LogoRow[]>("/api/explore/logos").then((rows) => {
          keptLogos = readLogos(rows);
          if (!gone) setLogos(keptLogos);
        // Without logos the page still works, with initials in their place.
        }, () => { if (!gone) setLogos(new Map()); });
      })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [attempt]);

  return (
    <main className="@container mx-auto w-full max-w-[1380px] has-[[data-ask-docked]]:max-w-none has-[[data-ask-docked]]:pr-[27rem] px-4 pb-20 pt-5 sm:px-6 lg:px-8 lg:pt-7">
      {data ? <Loaded data={data} logos={logos} /> : (
        <>
          <Heading>{totals ? `${fmt(totals.companies)} companies${totals.firstYear ? ` from every batch since ${totals.firstYear}` : ""}.` : "Every company from every batch."}</Heading>
          {failed ? (
            <div className="mt-8">
              <p className="text-sm">The companies did not load.</p>
              <button type="button" className={`${buttonClass} mt-3`} onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try again</button>
            </div>
          ) : (
            <div role="status" className="mt-8 space-y-5">
              <span className="sr-only">Loading companies</span>
              <div className="h-28 animate-pulse rounded-xl bg-muted" />
              <div className="h-56 animate-pulse rounded-xl bg-muted" />
              <div className="h-72 animate-pulse rounded-xl bg-muted" />
            </div>
          )}
        </>
      )}
    </main>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <h1 className="font-display text-4xl leading-none sm:text-[2.6rem]">Explore YC companies</h1>
      <p aria-live="polite" className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

const readUrl = (data: ExploreData) => readState(data, new URLSearchParams(window.location.search));

function Loaded({ data, logos }: { data: ExploreData; logos: Map<number, Logo> | null }) {
  const params = useSearchParams().toString();
  const state = useMemo(() => readState(data, new URLSearchParams(params)), [data, params]);
  const filterText = writeState(data, { ...state, company: null, view: "list", sort: "new" });
  // Opening a company or changing the order leaves the filters, and so the counts, as they were.
  const selection = useMemo(() => select(data, readState(data, new URLSearchParams(filterText)).filters), [data, filterText]);
  const active = useMemo(() => activeFilters(data, state.filters), [data, state]);
  const [sheet, setSheet] = useState(false);
  const panelPushed = useRef(false);

  // The address is the state: a link reopens the same view, and Back undoes the last change.
  const view = useMemo((): ExploreView => {
    const update: ExploreView["update"] = (change, { replace = false } = {}) => {
      const before = readUrl(data);
      const after = change(before);
      const text = writeState(data, after);
      if (text === writeState(data, before)) return;
      const url = text ? `/explore?${text}` : "/explore";
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      if (after.company === null) panelPushed.current = false;
      const changed = (Object.keys(after.filters) as (keyof ExploreState["filters"])[]).filter((key) => JSON.stringify(after.filters[key]) !== JSON.stringify(before.filters[key]));
      // Names of the filters only, as on the dashboard: never what was typed or chosen.
      if (changed.length > 0) captureEvent("filters_changed", { surface: "explore", filter_groups: changed, active_filter_count: activeFilters(data, after.filters).length });
      if (after.view === "compare" && (before.view !== "compare" || before.by !== after.by)) captureEvent("explore_compared", { group_by: after.by });
      if (after.company !== null && after.company !== before.company) captureEvent("company_opened", { company_id: after.company, surface: "explore" });
    };
    return {
      data, state, selection, active, logos, update,
      toggle: (key, value = 0) => update((current) => ({ ...current, filters: toggleFilter(data, current.filters, key, value) })),
      openCompany: (id) => {
        // From one company to a similar one is a step of its own, so Back returns to the first.
        const fromList = readUrl(data).company === null;
        update((current) => ({ ...current, company: id }));
        panelPushed.current = fromList;
      },
    };
  }, [data, state, selection, active, logos]);

  useEffect(() => {
    const left = () => { panelPushed.current = false; };
    window.addEventListener("popstate", left);
    return () => window.removeEventListener("popstate", left);
  }, []);

  const { update } = view;
  const closePanel = () => {
    // Undo the step that opened it, so Back then leaves the list instead of reopening the company.
    if (panelPushed.current) window.history.back();
    else update((current) => ({ ...current, company: null }));
  };
  const clear = () => update((current) => ({ ...current, filters: noFilters(), sort: startState().sort }));
  const count = selection.matches.length;
  const listKey = `${filterText}|${state.sort}`;

  return (
    <ExploreProvider value={view}>
      <div className="flex flex-col gap-4 @3xl:flex-row @3xl:items-end @3xl:justify-between">
        <Heading>
          {active.length > 0
            ? `${fmt(count)} ${count === 1 ? "company matches" : "companies match"}`
            : `${fmt(data.companies.length)} companies from every batch since ${data.years[0]}. Select anything to filter by it.`}
          {active.length > 0 ? null : (
            <>
              {" "}
              <span className="pointer-coarse:hidden">Right-click it to ask about it.</span>
              <span className="hidden pointer-coarse:inline">Press and hold to ask about it.</span>
            </>
          )}
        </Heading>
        <TextFilter />
      </div>

      <div className={cn("sticky top-12 z-30 -mx-4 mt-3 flex items-center gap-2 bg-background px-4 py-2 sm:-mx-6 sm:px-6 lg:top-0 @4xl:static @4xl:mx-0 @4xl:mt-4 @4xl:p-0", active.length === 0 && "@4xl:hidden")}>
        <Dialog.Root open={sheet} onOpenChange={setSheet}>
          <Dialog.Trigger className={`${buttonClass} @4xl:hidden`}><SlidersHorizontal aria-hidden="true" className="size-4" />Filters</Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content aria-describedby={undefined} className="fixed inset-x-0 bottom-0 top-12 z-50 mx-auto flex max-w-xl flex-col rounded-t-2xl border-t border-border bg-background outline-none">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <Dialog.Title className="font-semibold">Filters</Dialog.Title>
                <Dialog.Close className={buttonClass}>Close</Dialog.Close>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"><Facets /></div>
              <div className="flex gap-2 border-t border-border px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
                {active.length > 0 ? <button type="button" onClick={clear} className={`${buttonClass} h-11`}>Clear all</button> : null}
                <Dialog.Close className="h-11 flex-1 rounded-lg bg-foreground text-sm font-medium text-background">
                  Show {fmt(count)} {count === 1 ? "company" : "companies"}
                </Dialog.Close>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        {active.length > 0 ? (
          <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] @4xl:flex-wrap">
            {active.map((filter) => (
              <button
                key={`${filter.key}-${filter.value}`}
                type="button"
                {...askable(filter.key, filter.value)}
                aria-label={`Remove ${filter.label}`}
                onClick={() => view.toggle(filter.key, filter.value)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-2.5 text-[13px] transition hover:border-primary @4xl:h-8"
              >
                {filter.label}<X aria-hidden="true" className="size-3.5 text-muted-foreground" />
              </button>
            ))}
            <button type="button" onClick={clear} className={cn(quietClass, "shrink-0 px-1 py-2")}>Clear all</button>
          </div>
        ) : null}
      </div>

      {active.length === 0 && state.view === "list" ? <Questions /> : null}

      <div className="mt-5 grid-cols-[14.5rem_minmax(0,1fr)] gap-8 @4xl:grid @6xl:grid-cols-[17rem_minmax(0,1fr)]">
        <aside aria-label="Filters" className="hidden @4xl:block"><Facets /></aside>
        <div className="min-w-0">
          <Stats />
          <Years />
          <Results listKey={listKey} />
        </div>
      </div>
      <CompanyPanel onClose={closePanel} />
      <HoverTip />
      <Ask closePanel={closePanel} />
    </ExploreProvider>
  );
}

const TYPING_PAUSE = 160;

function TextFilter() {
  const { state, update } = useExplore();
  const { q } = state.filters;
  // What is being typed, until the address has caught up and the reader has left the box.
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const drop = () => { clearTimeout(timer.current); setDraft(null); };
    window.addEventListener("popstate", drop);
    return () => { clearTimeout(timer.current); window.removeEventListener("popstate", drop); };
  }, []);
  const apply = (text: string) => {
    clearTimeout(timer.current);
    // One word is one step back, not one step per letter.
    update((current) => ({ ...current, filters: { ...current.filters, q: text } }), { replace: q !== "" });
  };
  return (
    <div className="w-full @3xl:max-w-[26rem]">
      <label className="flex h-11 items-center gap-2.5 rounded-lg border border-border bg-card px-3.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30">
        <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <input
          type="search"
          value={draft ?? q}
          maxLength={120}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => apply(text), TYPING_PAUSE);
          }}
          onBlur={() => {
            if (draft === null) return;
            apply(draft);
            setDraft(null);
          }}
          autoComplete="off"
          placeholder="Filter by name or what it does"
          aria-label="Filter by name or what it does"
          className="h-full w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
        />
      </label>
      {q ? (
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          Matches these words.{" "}
          <Link href={`/dashboard?q=${encodeURIComponent(q)}`} prefetch={false} rel="nofollow" className="underline underline-offset-4 hover:text-foreground">Search by meaning</Link>
          {" "}with a free account.
        </p>
      ) : null}
    </div>
  );
}

function Questions() {
  const { data, update } = useExplore();
  const groups = useMemo(() => starterQuestions(data), [data]);
  return (
    <section aria-label="Questions to start from" className="mt-3 flex snap-x snap-mandatory gap-6 overflow-x-auto border-y border-border py-4 [scrollbar-width:none] @3xl:grid @3xl:grid-cols-2 @3xl:gap-x-8 @6xl:grid-cols-4">
      {groups.map((group, groupIndex) => (
        <div key={group.title} className="w-[84%] shrink-0 snap-start @3xl:w-auto">
          <h2 className="mb-1 text-[13px] text-muted-foreground">{group.title}</h2>
          {group.questions.map((question, index) => (
            <button
              key={question.text}
              type="button"
              {...askable("question", `${groupIndex}.${index}`)}
              onClick={() => {
                captureEvent("explore_question_opened", { question: question.text });
                update(() => question.state);
                window.scrollTo({ top: 0 });
              }}
              className="flex w-full items-baseline justify-between gap-3 py-2 text-left text-sm font-semibold leading-snug transition-colors hover:text-primary"
            >
              {question.text}
              {question.count !== null ? (
                <span className="shrink-0 text-[13px] font-normal tabular-nums text-muted-foreground">{plural(question.count, "company", "companies")}</span>
              ) : null}
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

function Stats() {
  const { data, selection, active } = useExplore();
  const all = useMemo(() => summarize(data.companies), [data]);
  const here = useMemo(() => summarize(selection.matches), [selection]);
  const filtered = active.length > 0;
  const none = here.companies === 0;
  const items: { stat: StatKey; value: string; note: string | null }[] = [
    { stat: "companies", value: fmt(here.companies), note: filtered ? `of ${fmt(all.companies)}` : null },
    { stat: "active", value: none ? "–" : percent(here.active), note: `${percent(all.active)} across YC` },
    { stat: "exited", value: none ? "–" : percent(here.exited), note: `${percent(all.exited)} across YC` },
    { stat: "hiring", value: none ? "–" : percent(here.hiring), note: `${percent(all.hiring)} across YC` },
    { stat: "team", value: here.team === null ? "–" : fmt(here.team), note: `${all.team ?? "–"} across YC` },
  ];
  return (
    <dl className="mb-4 flex overflow-x-auto [scrollbar-width:none] @3xl:grid @3xl:grid-cols-[repeat(5,auto)]">
      {items.map((item) => (
        <div key={item.stat} {...askable("stat", item.stat)} tabIndex={0} className="shrink-0 border-l border-border px-3.5 first:border-0 first:pl-0">
          <dt className="whitespace-nowrap text-[13px] text-muted-foreground">{STATS[item.stat]}</dt>
          <dd className="font-display text-3xl leading-tight tabular-nums">{item.value}</dd>
          {filtered && item.note ? <dd className="whitespace-nowrap text-[13px] text-muted-foreground">{item.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function Results({ listKey }: { listKey: string }) {
  const { state, update } = useExplore();
  const comparing = state.view === "compare";
  const tab = (view: ExploreState["view"], label: string) => (
    <button
      type="button"
      aria-pressed={state.view === view}
      onClick={() => update((current) => ({ ...current, view }))}
      className={cn("-mb-px border-b-2 py-2.5 text-[15px] font-semibold transition-colors", state.view === view ? "border-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {label}
    </button>
  );
  return (
    <section aria-label={comparing ? "Groups" : "Companies"} className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 @xl:border-b @xl:border-border">
        <div className="flex w-full gap-5 border-b border-border @xl:w-auto @xl:border-0">{tab("list", "Companies")}{tab("compare", "Compare groups")}</div>
        <div className="w-full py-2.5 @xl:w-auto @xl:py-0">
          {comparing ? (
            <select aria-label="Group by" value={state.by} className={selectClass} onChange={(event) => update((current) => ({ ...current, by: event.target.value as CompareKey, order: null }))}>
              {COMPARE_KEYS.map((key) => <option key={key} value={key}>By {key === "tool" ? "tool" : KEY_LABEL[key].toLowerCase()}</option>)}
            </select>
          ) : (
            <select aria-label="Sort" value={state.sort} className={selectClass} onChange={(event) => update((current) => ({ ...current, sort: event.target.value as Sort }))}>
              {Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          )}
        </div>
      </div>
      {comparing ? <Compare key={state.by} /> : <CompanyList key={listKey} />}
    </section>
  );
}
