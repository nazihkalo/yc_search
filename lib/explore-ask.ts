// "Ask about anything" on the Explore page: what was picked, the questions offered for it, and their
// answers, all counted in the browser from the list already there. A typed question goes to the chat
// with the same subject attached. Nothing here may import server code.

import { type ChatContext, CONTEXT_MAX_IDS, type ExploreContextFilters } from "./agent/context";
import {
  ACTIVE, activeFilters, type ActiveFilter, CLOSED, type Company, compareGroups, countBy, type CompareKey, type ExploreData, type ExploreState, type FilterKey,
  type Filters, groupOf, industryOfSub, LIST_KEYS, type ListKey, noFilters, select, SIZES, starterQuestions, STATUSES, summarize, valueLabel, valueName,
  valueNamed, valuesOf,
} from "./explore-data";

export const STATS = { companies: "Companies", active: "Still active", exited: "Acquired or public", hiring: "Hiring now", team: "Typical team" } as const;
export type StatKey = keyof typeof STATS;

export type Subject =
  | { kind: "company"; id: number }
  | { kind: "filter"; key: FilterKey; value: number; /** The words of a text filter. */ text?: string }
  | { kind: "stat"; stat: StatKey }
  | { kind: "question"; text: string };

// --- Marking things on the page ------------------------------------------------------------

/** Spread on anything that can be asked about. `token` is "company:5", "year:2021", "stat:team" or "question:0.1". */
export const askable = (kind: FilterKey | "company" | "stat" | "question", value: number | string = 0) => ({ "data-ask": `${kind}:${value}` });

export function readToken(data: ExploreData, filters: Filters, token: string): Subject | null {
  const [kind, value = ""] = token.split(":");
  const number = Number(value);
  if (kind === "company") return data.byId.has(number) ? { kind, id: number } : null;
  if (kind === "stat") return Object.hasOwn(STATS, value) ? { kind, stat: value as StatKey } : null;
  if (kind === "question") {
    const [group, index] = value.split(".").map(Number);
    const question = starterQuestions(data)[group]?.questions[index];
    return question ? { kind, text: question.text } : null;
  }
  if (kind === "q") return filters.q.trim() ? { kind: "filter", key: "q", value: 0, text: filters.q.trim() } : null;
  if (kind === "hiring" || kind === "remote") return { kind: "filter", key: kind, value: 0 };
  return (LIST_KEYS as readonly string[]).includes(kind) ? { kind: "filter", key: kind as ListKey, value: number } : null;
}

export const tokenOf = (subject: Subject): string | null => {
  switch (subject.kind) {
    case "company": return `company:${subject.id}`;
    case "stat": return `stat:${subject.stat}`;
    case "filter": return `${subject.key}:${subject.value}`;
    case "question": return null;
  }
};

export const sameSubject = (a: Subject, b: Subject) => JSON.stringify(a) === JSON.stringify(b);

/** Two companies, or two groups of companies. A figure or a ready-made question has no second to hold against it. */
export const canCompare = (a: Subject, b?: Subject) => {
  const sort = (subject: Subject) => (subject.kind === "company" ? "company" : subject.kind === "filter" && subject.key !== "q" ? "group" : null);
  return sort(a) !== null && (b === undefined || (sort(a) === sort(b) && !sameSubject(a, b)));
};

/** Names instead of positions, so a question kept through sign-in still means the same after the data changes. */
export const storeSubject = (data: ExploreData, subject: Subject) =>
  subject.kind === "filter" && isListKey(subject.key) ? { ...subject, value: valueName(data, subject.key, subject.value) } : subject;

export function restoreSubject(data: ExploreData, stored: unknown): Subject | null {
  const subject = stored as { kind?: unknown; id?: unknown; stat?: unknown; text?: unknown; key?: unknown; value?: unknown } | null;
  switch (subject?.kind) {
    case "company": return data.byId.has(Number(subject.id)) ? { kind: "company", id: Number(subject.id) } : null;
    case "stat": return Object.hasOwn(STATS, String(subject.stat)) ? { kind: "stat", stat: subject.stat as StatKey } : null;
    case "question": return questionNamed(data, String(subject.text)) ? { kind: "question", text: String(subject.text) } : null;
    case "filter": {
      const key = String(subject.key);
      if (key === "q") return typeof subject.text === "string" ? { kind: "filter", key, value: 0, text: subject.text.slice(0, 120) } : null;
      if (key === "hiring" || key === "remote") return { kind: "filter", key, value: 0 };
      const value = isListKey(key) ? valueNamed(data, key, String(subject.value)) : -1;
      return value >= 0 ? { kind: "filter", key: key as ListKey, value } : null;
    }
    default: return null;
  }
}

const isListKey = (key: string): key is ListKey => (LIST_KEYS as readonly string[]).includes(key);
const questionNamed = (data: ExploreData, text: string) =>
  starterQuestions(data).flatMap((group) => group.questions).find((question) => question.text === text);
export const questionState = (data: ExploreData, text: string): ExploreState | undefined => questionNamed(data, text)?.state;

// --- Names ---------------------------------------------------------------------------------

export function labelOf(data: ExploreData, subject: Subject): string {
  switch (subject.kind) {
    case "company": return data.byId.get(subject.id)?.name ?? "Company";
    case "stat": return STATS[subject.stat];
    case "question": return subject.text;
    case "filter":
      if (subject.key === "q") return `“${subject.text}”`;
      if (subject.key === "hiring") return "Hiring";
      if (subject.key === "remote") return "Remote friendly";
      return subject.key === "size" ? `${valueLabel(data, "size", subject.value)} people` : valueLabel(data, subject.key, subject.value);
  }
}

const STATUS_WORDS = ["companies still active", "acquired companies", "companies that went public", "companies that closed"];

/** The subject inside a sentence: "companies in London". */
function wordsOf(data: ExploreData, subject: Subject): string {
  if (subject.kind !== "filter") return subject.kind === "company" ? labelOf(data, subject) : "these companies";
  const label = labelOf(data, subject);
  switch (subject.key) {
    case "q": return `companies matching ${label}`;
    case "hiring": return "companies hiring now";
    case "remote": return "remote-friendly companies";
    case "year": return `companies from ${label}`;
    case "place": case "region": return `companies in ${label}`;
    case "size": return `teams of ${valueLabel(data, "size", subject.value).replace("Over", "over")}`;
    case "tool": return `companies using ${label}`;
    case "status": return STATUS_WORDS[subject.value];
    default: return `${label} companies`;
  }
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (share: number) => (share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);
const people = (n: number) => `${fmt(n)} ${n === 1 ? "person" : "people"}`;

// --- Which companies a question is about ---------------------------------------------------

/** The filters that still hold when these are the subject: one of their own kind gives way, or it would hide them. */
export function filtersAround(filters: Filters, subjects: Subject[]): Filters {
  const next: Filters = { ...filters };
  for (const subject of subjects) {
    if (subject.kind === "company" || subject.kind === "question") return noFilters();
    if (subject.kind === "stat") continue;
    const { key, value } = subject;
    if (key === "q") next.q = "";
    else if (key === "hiring" || key === "remote") next[key] = false;
    // A company has many tags and tools, so the others still apply.
    else if (key === "tag" || key === "tool") next[key] = next[key].filter((other) => other !== value);
    else for (const other of LIST_KEYS) if (groupOf(other) === groupOf(key)) next[other] = [];
  }
  return next;
}

/** What to name beside the subject as still applying. */
export const filtersBeside = (data: ExploreData, filters: Filters, subjects: Subject[]): ActiveFilter[] => activeFilters(data, filtersAround(filters, subjects));

function withSubject(data: ExploreData, around: Filters, subject: Subject): Filters {
  if (subject.kind === "question") return questionState(data, subject.text)?.filters ?? noFilters();
  if (subject.kind !== "filter") return around;
  const { key, value } = subject;
  if (key === "q") return { ...around, q: subject.text ?? "" };
  if (key === "hiring" || key === "remote") return { ...around, [key]: true };
  return { ...around, [key]: [...around[key], value] };
}

type Scope = {
  data: ExploreData;
  subject: Subject;
  words: string;
  set: Company[];
  setFilters: Filters;
  /** What the set is held against: everything in the filters, or all of YC when that is the set itself. */
  base: Company[];
  baseFilters: Filters;
  baseName: string;
  /** Everything in the filters, before that exchange. */
  around: Company[];
  aroundFilters: Filters;
};

function scopeOf(data: ExploreData, filters: Filters, subject: Subject, subjects = [subject]): Scope {
  const aroundFilters = filtersAround(filters, subjects);
  const setFilters = withSubject(data, aroundFilters, subject);
  const around = select(data, aroundFilters).matches;
  const set = select(data, setFilters).matches;
  const whole = set.length === around.length || around.length === data.companies.length;
  return {
    data, subject, words: wordsOf(data, subject), set, setFilters, around, aroundFilters,
    base: whole ? data.companies : around,
    baseFilters: whole ? noFilters() : aroundFilters,
    baseName: whole ? "YC overall" : "everything in your filters",
  };
}

// --- Answers -------------------------------------------------------------------------------

export type Bar = { label: string; share: number; text: string; on: boolean };
export type Answer = {
  /** The answer in one sentence. */
  lead?: string;
  text?: string;
  bars?: Bar[];
  table?: { head: string[]; rows: string[][] };
  companies?: number[];
  note?: string;
};
export type Suggestion = { id: string; text: string } & ({ answer: () => Answer } | { /** Answered by the server's similarity search. */ similarTo: number });

const isActive = (company: Company) => company.status === ACTIVE;
const isExit = (company: Company) => company.status !== ACTIVE && company.status !== CLOSED;
const shareOf = (companies: Company[], test: (company: Company) => boolean) => (companies.length > 0 ? companies.filter(test).length / companies.length : 0);

const RATES = [
  { key: "active", label: "Still active", set: (filters: Filters) => filters.status.length > 0 },
  { key: "exited", label: "Acquired or public", set: (filters: Filters) => filters.status.length > 0 },
  { key: "hiring", label: "Hiring now", set: (filters: Filters) => filters.hiring },
] as const;

function toBars(items: { label: string; share: number; text?: string; on: boolean }[]): Bar[] {
  const most = Math.max(0.001, ...items.map((item) => item.share));
  return items.map((item) => ({ label: item.label, share: item.share / most, text: item.text ?? pct(item.share), on: item.on }));
}

/** Values more common in the set than in the base, by how much. Leaves out what the set was chosen by. */
function moreCommon(scope: Scope, key: ListKey) {
  const known = (companies: Company[]) => (key === "tool" ? companies.filter((company) => company.hasToolList) : companies);
  const set = known(scope.set);
  const base = known(scope.base);
  if (set.length < 5) return [];
  const inBase = countBy(base, key);
  const chosen = new Set(scope.setFilters[key].filter((value) => !scope.baseFilters[key].includes(value)));
  // Fintech is an industry and a tag: under either, the other says nothing new.
  const names = new Set(LIST_KEYS.flatMap((other) => scope.setFilters[other]
    .filter((value) => !scope.baseFilters[other].includes(value)).map((value) => valueLabel(scope.data, other, value))));
  return [...countBy(set, key)]
    .filter(([value, count]) => count >= 3 && !chosen.has(value) && !names.has(valueLabel(scope.data, key, value)))
    .map(([value, count]) => ({ label: valueLabel(scope.data, key, value), here: count / set.length, there: (inBase.get(value) ?? 0) / base.length }))
    .filter((item) => item.here > item.there)
    .sort((a, b) => b.here - b.there - (a.here - a.there));
}

function standsOut(scope: Scope): Answer {
  const { data, set, base, baseName, setFilters, baseFilters, subject } = scope;
  const here = summarize(set);
  const there = summarize(base);
  // A rate the set was chosen by says nothing about it.
  const rates = RATES.filter((rate) => (!rate.set(setFilters) || rate.set(baseFilters)) && !(here[rate.key] === there[rate.key] && here[rate.key] % 1 === 0));
  const widest = [...rates].sort((a, b) => Math.abs(here[b.key] - there[b.key]) - Math.abs(here[a.key] - there[a.key]))[0];
  const gap = widest ? Math.abs(here[widest.key] - there[widest.key]) : 0;
  const key: ListKey = subject.kind === "filter" && (subject.key === "tag" || subject.key === "tool") ? "industry" : "tag";
  const common = moreCommon(scope, key)[0];
  const differs = common && common.here - common.there > 0.04;
  const sized = (setFilters.size.length === 0 || baseFilters.size.length > 0) && here.team !== null && there.team !== null;
  return {
    lead: gap < 0.03
      ? differs
        ? `${common.label} is the clearest difference: ${pct(common.here)} of ${scope.words}, against ${pct(common.there)} for ${baseName}.`
        : `${capital(scope.words)} look much like ${baseName}.`
      : `${pct(here[widest.key])} are ${widest.label.toLowerCase()}, against ${pct(there[widest.key])} for ${baseName}.`,
    text: [
      differs && gap >= 0.03 ? `${common.label} is more common here: ${pct(common.here)} against ${pct(common.there)}.` : "",
      sized ? `The typical team is ${people(here.team!)}, against ${fmt(there.team!)}.` : "",
    ].filter(Boolean).join(" "),
    table: {
      head: ["", subject.kind === "filter" ? labelOf(data, subject) : "These", base === data.companies ? "All of YC" : "Your filters"],
      rows: [
        ["Companies", fmt(set.length), fmt(base.length)],
        ...rates.map((rate) => [rate.label, pct(here[rate.key]), pct(there[rate.key])]),
        ...(sized ? [["Typical team", fmt(here.team!), fmt(there.team!)]] : []),
      ],
    },
  };
}

const biggest = (companies: Company[]) =>
  companies.filter((company) => isActive(company) && company.team > 0).sort((a, b) => b.team - a.team || a.id - b.id).slice(0, 5).map((company) => company.id);

function largestTeams({ set, subject, words }: Scope): Answer {
  const companies = biggest(set);
  if (companies.length === 0) return { text: "None of these companies is active with a known team size." };
  const among = subject.kind === "filter" ? `${fmt(set.length)} ${words}` : set.length === 1 ? "this one company" : `these ${fmt(set.length)} companies`;
  return { text: `The largest active teams among ${among}:`, companies };
}

function moreCommonAnswer(scope: Scope, key: ListKey): Answer {
  const items = moreCommon(scope, key).slice(0, 5);
  if (items.length === 0) return { text: "Too few of these companies to say, or nothing is more common here than elsewhere." };
  const known = scope.set.filter((company) => company.hasToolList).length;
  return {
    lead: `${items[0].label} stands out most: ${pct(items[0].here)} of ${scope.words}, against ${pct(items[0].there)} for ${scope.baseName}.`,
    text: items.length > 1 ? "What is more common here than elsewhere, widest gap first:" : undefined,
    bars: toBars(items.map((item, index) => ({ label: item.label, share: item.here, on: index === 0 }))),
    note: key === "tool" ? `Counted among the ${fmt(known)} here that publish the tools they use.` : undefined,
  };
}

const TREND_YEARS = 8;

function growing(scope: Scope, key: CompareKey, value: number): Answer {
  const { data, around } = scope;
  const comparison = compareGroups(data, around, key);
  const row = comparison.rows.find((item) => item.value === value);
  if (!row || !comparison.hasTrend) return { text: "There are too few companies here to see a trend." };
  const { before, now } = comparison;
  const verdict = Math.abs(row.change) < 0.01 ? "Roughly steady." : row.change > 0 ? "Yes, its share is rising." : "No, its share is falling.";
  const points = row.trend.flatMap((share, index) => (share === null ? [] : [{ label: String(comparison.years[index]), share, on: comparison.years[index] === now }]));
  return {
    lead: verdict,
    text: `${capital(scope.words)} were ${pct(row.before)} of the ${before[0]} and ${before[1]} batches and ${pct(row.now)} of ${now}'s.`,
    bars: toBars(points.slice(-TREND_YEARS)),
    note: `Share of each year's companies${around.length < data.companies.length ? " in your filters" : ""}.`,
  };
}

function nextToOtherYears({ set, around }: Scope, year: number): Answer {
  const years = [-2, -1, 0, 1, 2].map((step) => year + step)
    .map((other) => ({ year: other, companies: around.filter((company) => company.year === other) }))
    .filter((item) => item.companies.length >= 5);
  if (set.length === 0) return { text: "No company from this year matches your filters." };
  return {
    lead: `${pct(shareOf(set, isExit))} of ${year} companies were acquired or went public, and ${pct(shareOf(set, isActive))} are still active.`,
    ...(years.length > 1 ? {
      text: "Share acquired or public, by year:",
      bars: toBars(years.map((item) => ({ label: String(item.year), share: shareOf(item.companies, isExit), on: item.year === year }))),
      note: "Newer batches have had less time to exit.",
    } : {}),
  };
}

const SPANS = [2005, 2015, 2019, 2022, 2025];

/** Batch years a figure can be split by: single years when there are few, otherwise spans of them. */
function yearGroups(data: ExploreData, companies: Company[], single: boolean) {
  const byYear = countBy(companies, "year");
  const years = [...byYear.keys()].sort((a, b) => a - b);
  const groups = single || years.length <= 6
    ? years.slice(-10).map((year) => ({ label: String(year), from: year, to: year }))
    : SPANS.map((from, index) => ({ from, to: (SPANS[index + 1] ?? data.years.at(-1)! + 1) - 1 }))
      .map(({ from, to }) => ({ from, to, label: to > from ? `${from}–${String(to).slice(2)}` : String(from) }));
  return groups
    .map((group) => ({ label: group.label, companies: companies.filter((company) => company.year >= group.from && company.year <= group.to) }))
    .filter((group) => group.companies.length >= (single ? 1 : 5));
}

function byBatchYear({ data, set }: Scope, stat: StatKey): Answer {
  const groups = yearGroups(data, set, stat === "companies").map(({ label, companies }) => ({ label, value: summarize(companies)[stat] ?? 0 }));
  const top = groups.reduce((best, group) => (group.value > best.value ? group : best), groups[0]);
  const shortened = stat === "companies" && countBy(set, "year").size > groups.length;
  const show = (value: number) => (stat === "companies" || stat === "team" ? fmt(value) : pct(value));
  const level = groups.every((group) => show(group.value) === show(top.value));
  const unit = stat === "companies" ? " companies" : stat === "team" ? " people" : "";
  return {
    lead: stat === "companies" && !level ? `${shortened ? `Of the last ${groups.length} years, ${top.label} has` : `${top.label} has`} the most, with ${fmt(top.value)}.`
      : level ? `It is the same in every batch year, at ${show(top.value)}${unit}.` : `It is highest for ${top.label}, at ${show(top.value)}${unit}.`,
    bars: toBars(groups.map((group) => ({ label: group.label, share: group.value, text: show(group.value), on: !level && group === top }))),
    note: stat === "exited" || stat === "active" ? "Newer batches have had less time to exit or close." : undefined,
  };
}

function unusualTools({ data }: Scope, company: Company): Answer {
  const known = data.companies.filter((other) => other.hasToolList);
  const users = countBy(known, "tool");
  const tools = [...company.tools].sort((a, b) => (users.get(a) ?? 0) - (users.get(b) ?? 0)).slice(0, 5);
  return {
    lead: `${company.name} lists ${fmt(company.tools.length)} tools we track.`,
    text: "Its least common choices, with the share of YC companies that use each:",
    bars: toBars(tools.map((tool, index) => ({ label: data.tools[tool].name, share: (users.get(tool) ?? 0) / known.length, on: index === 0 }))),
    note: `Counted among the ${fmt(known.length)} YC companies that publish the tools they use.`,
  };
}

const peersOf = (data: ExploreData, company: Company) =>
  data.companies.filter((other) => other !== company && other.year === company.year && other.industry === company.industry && isActive(other) && other.team > 0);

function teamForAge({ data }: Scope, company: Company): Answer {
  const peers = peersOf(data, company);
  const smaller = shareOf(peers, (other) => other.team < company.team);
  const typical = summarize(peers).team ?? 0;
  return {
    lead: `${smaller >= 0.6 ? "Yes" : smaller >= 0.4 ? "About typical" : "No"}. ${company.name} has ${people(company.team)}, more than ${pct(smaller)} of its peers.`,
    text: `Its peers are the ${fmt(peers.length)} other active ${data.industries[company.industry]} companies from ${company.year}, where the typical team is ${fmt(typical)}.`,
  };
}

function batchMates({ data }: Scope, company: Company): Answer {
  const batch = data.companies.filter((other) => other.batch === company.batch && other !== company);
  // Nothing has happened yet to a new batch.
  if (batch.every(isActive)) return { text: `${data.batches[company.batch]} has ${fmt(batch.length)} other companies, all still active. The largest teams:`, companies: biggest(batch) };
  return {
    lead: `${pct(shareOf(batch, isActive))} of the other ${fmt(batch.length)} companies in ${data.batches[company.batch]} are still active, and ${pct(shareOf(batch, isExit))} were acquired or went public.`,
    text: "The largest active teams:",
    companies: biggest(batch),
  };
}

function compareCompanies(data: ExploreData, a: Company, b: Company): Answer {
  const shared = (key: "tag" | "tool") => valuesOf(a, key).filter((value) => valuesOf(b, key).includes(value)).slice(0, 4).map((value) => valueLabel(data, key, value));
  const tags = shared("tag");
  const tools = shared("tool");
  const facts: [string, (company: Company) => string][] = [
    ["Batch", (company) => data.batches[company.batch] ?? "Unknown"],
    ["Team", (company) => (company.team > 0 ? fmt(company.team) : "Unknown")],
    ["Status", (company) => STATUSES[company.status].short],
    ["City", (company) => data.places[company.places[0]] ?? (company.remote === 2 ? "Remote" : "Unknown")],
    ["Industry", (company) => data.industries[company.industry] ?? "Unknown"],
    ["Hiring", (company) => (company.hiring ? "Yes" : "No")],
  ];
  return {
    lead: tags.length > 0 ? `Both are tagged ${tags.join(", ")}.` : "They share no tags.",
    text: tools.length > 0 ? `Both use ${tools.join(", ")}.` : undefined,
    table: { head: ["", a.name, b.name], rows: facts.map(([label, fact]) => [label, fact(a), fact(b)]) },
  };
}

function compareSets(a: Scope, b: Scope): Answer {
  const names = [labelOf(a.data, a.subject), labelOf(b.data, b.subject)];
  if (a.set.length === 0 || b.set.length === 0) return { text: `No company in your filters is in ${a.set.length === 0 ? names[0] : names[1]}.` };
  const [one, two] = [summarize(a.set), summarize(b.set)];
  const rates = RATES.filter((rate) => !rate.set(a.setFilters) && !rate.set(b.setFilters));
  const widest = [...rates].sort((x, y) => Math.abs(one[y.key] - two[y.key]) - Math.abs(one[x.key] - two[x.key]))[0];
  const first = new Set(a.set);
  const both = b.set.filter((company) => first.has(company)).length;
  return {
    lead: !widest ? undefined : Math.abs(one[widest.key] - two[widest.key]) < 0.02
      ? "They look much alike on these figures."
      : `The widest gap is “${widest.label.toLowerCase()}”: ${pct(one[widest.key])} for ${names[0]}, ${pct(two[widest.key])} for ${names[1]}.`,
    text: both > 0 ? `${fmt(both)} ${both === 1 ? "company is" : "companies are"} in both.` : undefined,
    table: {
      head: ["", ...names],
      rows: [
        ["Companies", fmt(one.companies), fmt(two.companies)],
        ...rates.map((rate) => [rate.label, pct(one[rate.key]), pct(two[rate.key])]),
        ["Typical team", one.team === null ? "–" : fmt(one.team), two.team === null ? "–" : fmt(two.team)],
      ],
    },
  };
}

// --- The questions offered -----------------------------------------------------------------

/** At most three, each one this data can answer without repeating what was picked. Pass no filters to ignore them. */
export function suggestionsFor(data: ExploreData, filters: Filters, subjects: Subject[]): Suggestion[] {
  const [subject, other] = subjects;
  if (other) {
    return [{
      id: "compare",
      text: `How do ${labelOf(data, subject)} and ${labelOf(data, other)} compare?`,
      answer: () => (subject.kind === "company" && other.kind === "company"
        ? compareCompanies(data, data.byId.get(subject.id)!, data.byId.get(other.id)!)
        : compareSets(scopeOf(data, filters, subject, subjects), scopeOf(data, filters, other, subjects))),
    }];
  }
  const scope = scopeOf(data, filters, subject);
  const { set, setFilters, aroundFilters } = scope;
  const offer = (id: string, text: string, answer: () => Answer, when = true): Suggestion[] => (when ? [{ id, text, answer }] : []);
  const largest = offer("largest", "Who has the largest teams?", () => largestTeams(scope));

  if (subject.kind === "company") {
    const company = data.byId.get(subject.id)!;
    return [
      { id: "similar", text: "Who else does something similar?", similarTo: company.id },
      ...(company.tools.length > 2
        ? offer("unusual_tools", "Which of its tools are unusual?", () => unusualTools(scope, company))
        : offer("team_for_age", "Is this a big team for its age?", () => teamForAge(scope, company), isActive(company) && company.team > 0 && company.industry >= 0 && company.year > 0 && peersOf(data, company).length >= 5)),
      ...offer("batch", company.year < data.latestYear ? `How did the rest of ${data.batches[company.batch]} do?` : `Who else is in ${data.batches[company.batch]}?`, () => batchMates(scope, company), company.batch >= 0),
    ];
  }
  if (set.length === 0) return [];
  const whole = set.length === data.companies.length;
  if (subject.kind === "stat" || (subject.kind === "question" && whole)) {
    const stat = subject.kind === "stat" ? subject.stat : "companies";
    const given = RATES.some((rate) => rate.key === stat && rate.set(setFilters)) || (stat === "team" && setFilters.size.length > 0);
    return [
      ...offer("by_year", "How does this change by batch year?", () => byBatchYear(scope, stat), !given && yearGroups(data, set, stat === "companies").length > 1),
      ...offer("against_yc", "How does this compare with all of YC?", () => standsOut(scope), !whole),
      ...largest,
    ];
  }
  const stands = offer("stands_out", "What stands out here?", () => standsOut(scope));
  const builds = offer("builds", "What do they build?", () => moreCommonAnswer(scope, "tag"));
  const oneIndustry = aroundFilters.industry.length + aroundFilters.sub.length === 1;
  const industries = offer("industries", "Which industries are they in?", () => moreCommonAnswer(scope, "industry"), !oneIndustry);
  if (subject.kind === "question") return [...stands, ...builds, ...largest];

  const { key, value } = subject;
  const timed = aroundFilters.year.length > 0 || aroundFilters.batch.length > 0;
  const filtered = activeFilters(data, aroundFilters).length > 0;
  const grows = (name: string) => offer(
    "growing", filtered ? `Is ${name} growing within your filters?` : `Is ${name} growing in YC?`, () => growing(scope, key as CompareKey, value), !timed,
  );
  switch (key) {
    case "year":
      return [
        ...offer("other_years", `How did ${value} turn out next to other years?`, () => nextToOtherYears(scope, value), aroundFilters.status.length === 0),
        ...builds, ...largest,
      ];
    case "tool":
      return [
        ...offer("other_tools", "What else do these companies use?", () => moreCommonAnswer(scope, "tool")),
        ...offer("industries", "Which industries pick it?", () => moreCommonAnswer(scope, "industry"), !oneIndustry),
        ...largest,
      ];
    case "place": case "region":
      return [...offer("known_for", `What is ${labelOf(data, subject)} known for?`, () => moreCommonAnswer(scope, "tag")), ...grows(labelOf(data, subject)), ...largest];
    case "industry": case "sub": case "tag":
      return [
        ...grows("this"), ...stands,
        ...offer("tools", "What tools do they pick?", () => moreCommonAnswer(scope, "tool"), key !== "tag"),
        ...largest,
      ].slice(0, 3);
    case "size": case "status":
      return [...stands, ...builds, ...industries, ...largest].slice(0, 3);
    default:
      return [...stands, ...builds, ...largest];
  }
}

/** Every company a server-side similarity search named that is on this page. */
export const similarAnswer = (data: ExploreData, ids: number[]): Answer => {
  const companies = ids.filter((id) => data.byId.has(id)).slice(0, 5);
  return companies.length > 0 ? { text: "Closest by what they do:", companies } : { text: "We have no similar companies on record for this one yet." };
};

// --- For the chat --------------------------------------------------------------------------

const STATUS_NAMES = ["Active", "Acquired", "Public", "Inactive"] as const;

function contextFilters(data: ExploreData, filters: Filters): ExploreContextFilters {
  const list = (key: ListKey, values = filters[key], name = (value: number) => valueName(data, key, value)) => (values.length > 0 ? values.slice(0, 30).map(name) : undefined);
  // A batch narrows its own year and a sub-industry its own industry, so the wider one is left out.
  const narrowed = new Set(filters.sub.map((sub) => industryOfSub(data, sub)));
  const years = filters.year.filter((year) => !filters.batch.some((batch) => data.batches[batch].includes(String(year))));
  return {
    text: filters.q.trim() || undefined,
    years: years.length > 0 ? years.slice(0, 40) : undefined,
    batches: list("batch"),
    industries: list("industry", filters.industry.filter((industry) => !narrowed.has(industry))),
    subIndustries: list("sub", filters.sub, (value) => valueLabel(data, "sub", value)),
    cities: list("place"),
    regions: list("region"),
    teamSizes: filters.size.length > 0 ? filters.size.map((size) => [SIZES[size].min, Number.isFinite(SIZES[size].max) ? SIZES[size].max : 0]) : undefined,
    statuses: filters.status.length > 0 ? filters.status.map((status) => STATUS_NAMES[status]) : undefined,
    tools: list("tool"),
    tags: list("tag"),
    hiring: filters.hiring || undefined,
    remote: filters.remote || undefined,
  };
}

export type Answered = { question: string; answer: string };

/** What goes with a typed question, so "these" means the same to the chat as it does on the page. */
export function contextFor(data: ExploreData, filters: Filters, subjects: Subject[], answered?: Answered): ChatContext {
  const most = Math.floor(CONTEXT_MAX_IDS / subjects.length);
  const beside = filtersBeside(data, filters, subjects);
  const names = subjects.map((subject) => labelOf(data, subject)).join(" and ");
  const within = beside.length > 0 ? ` within ${beside.length === 1 ? beside[0].label : `${beside.length} filters`}` : "";
  return {
    kind: "explore",
    label: `${names}${within}`.slice(0, 200),
    subjects: subjects.map((subject) => {
      const label = labelOf(data, subject).slice(0, 200);
      if (subject.kind === "company") return { label, company: subject.id };
      const { set, setFilters } = scopeOf(data, filters, subject, subjects);
      const { active, exited, hiring, team } = summarize(set);
      return {
        label, filters: contextFilters(data, setFilters), total: set.length,
        figures: set.length > 0 ? { active, exited, hiring, team } : undefined,
        ids: set.length > 0 && set.length <= most ? set.map((company) => company.id) : undefined,
      };
    }),
    answered: answered && { question: answered.question.slice(0, 200), answer: answered.answer.slice(0, 1500) },
  };
}

/** An answer as plain text, for the chat to follow up on. */
export function answerText(data: ExploreData, answer: Answer): string {
  return [
    answer.lead, answer.text,
    answer.bars?.map((bar) => `${bar.label}: ${bar.text}`).join("; "),
    answer.table && [answer.table.head, ...answer.table.rows].map((row) => row.join(" | ")).join("\n"),
    answer.companies?.map((id) => `${data.byId.get(id)?.name} (company id ${id})`).join("; "),
    answer.note,
  ].filter(Boolean).join("\n");
}
