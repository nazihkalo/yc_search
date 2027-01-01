// The Explore page's data and filter rules. Runs in the browser, on the whole YC list at once:
// every count on the page is a count of the companies the other filters leave, so nothing on it
// needs a request per click. Nothing here may import server code.

/** One company as it is sent: indexes into the name lists of the payload, in this order. */
export type ExploreRow = [
  id: number, name: string, oneLiner: string, batch: number, status: number, industry: number, sub: number,
  tags: number[], places: number[], regions: number[], remote: 0 | 1 | 2, team: number, hiring: 0 | 1, top: 0 | 1,
  tools: number[], hasToolList: 0 | 1,
];

/** Company id to logo, sent apart from the rows: they are two fifths of the bytes and no filter needs them. */
export type LogoRow = [id: number, logo: string];
export type Logo = { src: string | null; website: string | null };

export type ExplorePayload = {
  /** Oldest first. */
  batches: string[];
  industries: string[];
  /** "Industry|Sub-industry". */
  subs: string[];
  tags: string[];
  places: string[];
  regions: string[];
  tools: { name: string; domain: string | null; category: string }[];
  /** Tool category key to label, in the order the site lists them. */
  categories: [key: string, label: string][];
  rows: ExploreRow[];
};

export const STATUSES = [
  { slug: "active", label: "Still active", short: "Active" },
  { slug: "acquired", label: "Acquired", short: "Acquired" },
  { slug: "public", label: "Went public", short: "Public" },
  { slug: "closed", label: "Closed", short: "Closed" },
] as const;
export const ACTIVE = 0;
export const CLOSED = 3;

export const SIZES = [
  { slug: "1-5", min: 1, max: 5, label: "1–5" },
  { slug: "6-10", min: 6, max: 10, label: "6–10" },
  { slug: "11-25", min: 11, max: 25, label: "11–25" },
  { slug: "26-50", min: 26, max: 50, label: "26–50" },
  { slug: "51-200", min: 51, max: 200, label: "51–200" },
  { slug: "201-1000", min: 201, max: 1000, label: "201–1,000" },
  { slug: "1001", min: 1001, max: Infinity, label: "Over 1,000" },
] as const;

export type Company = {
  id: number;
  name: string;
  oneLiner: string;
  batch: number;
  year: number;
  status: number;
  industry: number;
  sub: number;
  tags: number[];
  places: number[];
  regions: number[];
  remote: 0 | 1 | 2;
  team: number;
  size: number;
  hiring: boolean;
  top: boolean;
  tools: number[];
  hasToolList: boolean;
  /** Lower-case words, each after a space, so a search matches from the start of a word. */
  text: string;
};

export type ExploreData = Omit<ExplorePayload, "rows"> & {
  companies: Company[];
  byId: Map<number, Company>;
  /** Every year from the first batch to the last. */
  years: number[];
  /** The newest year with most of its batches in; the year after it has only early names. */
  latestYear: number;
};

export const LIST_KEYS = ["year", "batch", "industry", "sub", "place", "region", "size", "status", "tool", "tag"] as const;
export type ListKey = (typeof LIST_KEYS)[number];
export type FilterKey = ListKey | "q" | "hiring" | "remote";
export type Filters = Record<ListKey, number[]> & { q: string; hiring: boolean; remote: boolean };

export const LOGO_PREFIX = "https://bookface-images.s3.amazonaws.com/small_logos/";

/** A company with no logo sends "site:" and its web address, whose icon stands in. */
export function readLogos(rows: LogoRow[]): Map<number, Logo> {
  return new Map(rows.map(([id, logo]) => [id, logo.startsWith("site:")
    ? { src: null, website: logo.slice(5) }
    : { src: logo.includes("://") ? logo : LOGO_PREFIX + logo, website: null }]));
}

const words = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

export function readPayload(payload: ExplorePayload): ExploreData {
  const { rows, ...names } = payload;
  const yearOfBatch = names.batches.map((batch) => Number(/\d{4}/.exec(batch)?.[0] ?? 0));
  const perYear = new Map<number, number>();
  const companies = rows.map(([id, name, oneLiner, batch, status, industry, sub, tags, places, regions, remote, team, hiring, top, tools, hasToolList]): Company => {
    const year = yearOfBatch[batch] ?? 0;
    if (year) perYear.set(year, (perYear.get(year) ?? 0) + 1);
    const about = [name, oneLiner, ...tags.map((tag) => names.tags[tag]), names.subs[sub] ?? names.industries[industry] ?? ""].join(" ");
    return {
      id, name, oneLiner, batch, year, status, industry, sub, tags, places, regions, remote, team, tools,
      size: team > 0 ? SIZES.findIndex((size) => team >= size.min && team <= size.max) : -1,
      hiring: hiring === 1,
      top: top === 1,
      hasToolList: hasToolList === 1,
      text: ` ${words(about).join(" ")}`,
    };
  });
  const known = [...perYear.keys()].sort((a, b) => a - b);
  const first = known[0] ?? 0;
  const last = known.at(-1) ?? 0;
  return {
    ...names,
    companies,
    byId: new Map(companies.map((company) => [company.id, company])),
    years: first ? Array.from({ length: last - first + 1 }, (_, index) => first + index) : [],
    latestYear: [...known].reverse().find((year) => perYear.get(year)! >= 100) ?? last,
  };
}

export const noFilters = (): Filters => ({
  q: "", hiring: false, remote: false,
  year: [], batch: [], industry: [], sub: [], place: [], region: [], size: [], status: [], tool: [], tag: [],
});

// --- Matching ------------------------------------------------------------------------------

// Filters that describe one thing share a group, and a company must pass every group. Inside a group any
// match will do, so its counts ignore the group itself. Tags and tools are the exception: a company has many,
// so a second choice asks for both. Either way the count beside a choice is what choosing it gives.
const GROUPS = ["q", "hiring", "remote", "year", "industry", "place", "size", "status", "tool", "tag"] as const;
type Group = (typeof GROUPS)[number];
export const groupOf = (key: FilterKey): Group =>
  key === "batch" ? "year" : key === "sub" ? "industry" : key === "region" ? "place" : key;

const anyOf = (chosen: number[], has: number[]) => chosen.length === 0 || has.some((value) => chosen.includes(value));

export const industryOfSub = (data: Pick<ExploreData, "subs" | "industries">, sub: number) =>
  data.industries.indexOf(data.subs[sub].split("|")[0]);

function groupTests(data: ExploreData, filters: Filters): Record<Group, (company: Company) => boolean> {
  const wanted = words(filters.q);
  const raw = filters.q.trim().toLowerCase();
  // A sub-industry narrows its own industry and leaves the other chosen industries whole.
  const narrowed = new Set(filters.sub.map((sub) => industryOfSub(data, sub)));
  const whole = filters.industry.filter((industry) => !narrowed.has(industry));
  // A batch likewise narrows its own year.
  const narrowedYears = new Set(filters.batch.map((batch) => Number(/\d{4}/.exec(data.batches[batch])?.[0] ?? 0)));
  const wholeYears = filters.year.filter((year) => !narrowedYears.has(year));
  return {
    // A text of only symbols has no words to look for, so it is looked for in names as typed.
    q: (company) => !raw || (wanted.length > 0
      ? wanted.every((word) => company.text.includes(` ${word}`)) || (raw.length > 2 && company.name.toLowerCase().includes(raw))
      : company.name.toLowerCase().includes(raw)),
    hiring: (company) => !filters.hiring || company.hiring,
    remote: (company) => !filters.remote || company.remote > 0,
    year: (company) => (filters.year.length === 0 && filters.batch.length === 0)
      || wholeYears.includes(company.year) || filters.batch.includes(company.batch),
    industry: (company) => (filters.industry.length === 0 && filters.sub.length === 0)
      || whole.includes(company.industry) || filters.sub.includes(company.sub),
    place: (company) => (filters.place.length === 0 && filters.region.length === 0)
      || company.places.some((place) => filters.place.includes(place)) || company.regions.some((region) => filters.region.includes(region)),
    size: (company) => anyOf(filters.size, [company.size]),
    status: (company) => anyOf(filters.status, [company.status]),
    tool: (company) => filters.tool.every((tool) => company.tools.includes(tool)),
    tag: (company) => filters.tag.every((tag) => company.tags.includes(tag)),
  };
}

export type Selection = {
  matches: Company[];
  /** The companies to count this filter's choices in. */
  pool: (key: FilterKey) => Company[];
};

export function select(data: ExploreData, filters: Filters): Selection {
  const tests = groupTests(data, filters);
  const checks = GROUPS.map((group) => tests[group]);
  const misses = data.companies.map((company) => {
    let bits = 0;
    for (let index = 0; index < checks.length; index += 1) if (!checks[index](company)) bits |= 1 << index;
    return bits;
  });
  const matches = data.companies.filter((_, index) => misses[index] === 0);
  const pools = new Map<Group, Company[]>([["tool", matches], ["tag", matches]]);
  return {
    matches,
    pool(key) {
      const group = groupOf(key);
      let found = pools.get(group);
      if (!found) {
        const own = 1 << GROUPS.indexOf(group);
        found = data.companies.filter((_, index) => (misses[index] & ~own) === 0);
        pools.set(group, found);
      }
      return found;
    },
  };
}

export function countMatches(data: ExploreData, filters: Filters) {
  const tests = Object.values(groupTests(data, filters));
  return data.companies.reduce((total, company) => total + (tests.every((test) => test(company)) ? 1 : 0), 0);
}

export function valuesOf(company: Company, key: ListKey): number[] {
  switch (key) {
    case "tag": return company.tags;
    case "place": return company.places;
    case "region": return company.regions;
    case "tool": return company.tools;
    case "year": return company.year ? [company.year] : [];
    default: return company[key] < 0 ? [] : [company[key]];
  }
}

export function countBy(companies: Company[], key: ListKey) {
  const counts = new Map<number, number>();
  for (const company of companies) for (const value of valuesOf(company, key)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

export const KEY_LABEL: Record<ListKey, string> = {
  year: "Year", batch: "Batch", industry: "Industry", sub: "Sub-industry", place: "City", region: "Country or region",
  size: "Team size", status: "What happened", tool: "Tools they use", tag: "Tag",
};

export function valueLabel(data: ExploreData, key: ListKey, value: number): string {
  switch (key) {
    case "year": return String(value);
    case "batch": return data.batches[value];
    case "industry": return data.industries[value];
    case "sub": return data.subs[value].split("|")[1];
    case "place": return data.places[value];
    case "region": return data.regions[value];
    case "size": return SIZES[value].label;
    case "status": return STATUSES[value].label;
    case "tool": return data.tools[value].name;
    case "tag": return data.tags[value];
  }
}

export type ActiveFilter = { key: FilterKey; value: number; label: string };

export function activeFilters(data: ExploreData, filters: Filters): ActiveFilter[] {
  const list: ActiveFilter[] = [];
  if (filters.q.trim()) list.push({ key: "q", value: 0, label: `“${filters.q.trim()}”` });
  if (filters.hiring) list.push({ key: "hiring", value: 0, label: "Hiring" });
  if (filters.remote) list.push({ key: "remote", value: 0, label: "Remote friendly" });
  for (const key of LIST_KEYS) {
    for (const value of filters[key]) {
      const name = valueLabel(data, key, value);
      list.push({ key, value, label: key === "tool" ? `Uses ${name}` : key === "size" ? `${name} people` : name });
    }
  }
  return list;
}

/** Turns one choice on or off. */
export function toggleFilter(data: ExploreData, filters: Filters, key: FilterKey, value: number): Filters {
  if (key === "q") return { ...filters, q: "" };
  if (key === "hiring" || key === "remote") return { ...filters, [key]: !filters[key] };
  const on = filters[key].includes(value);
  const next = { ...filters, [key]: on ? filters[key].filter((other) => other !== value) : [...filters[key], value] };
  // Dropping an industry or a year drops what was narrowed inside it.
  if (key === "industry" && on) next.sub = filters.sub.filter((sub) => industryOfSub(data, sub) !== value);
  if (key === "year" && on) next.batch = filters.batch.filter((batch) => !data.batches[batch].includes(String(value)));
  return next;
}

/** The companies of one compared group. What was chosen for the same subject gives way, or the two would add up. */
export function drillInto(filters: Filters, key: CompareKey, value: number): Filters {
  if (key === "tool" || key === "tag") return filters[key].includes(value) ? filters : { ...filters, [key]: [...filters[key], value] };
  const next = { ...filters };
  if (key === "industry" || key === "sub") Object.assign(next, { industry: [], sub: [] });
  if (key === "place" || key === "region") Object.assign(next, { place: [], region: [] });
  if (key === "year") next.batch = [];
  next[key] = [value];
  return next;
}

// --- The address bar -----------------------------------------------------------------------

export const SORTS = { new: "Newest batch first", top: "YC top companies first", team: "Largest team first", name: "A to Z" } as const;
export type Sort = keyof typeof SORTS;
export const COMPARE_KEYS = ["industry", "sub", "tag", "place", "region", "size", "tool", "year"] as const;
export type CompareKey = (typeof COMPARE_KEYS)[number];

export const COMPARE_SORTS = ["count", "before", "now", "change", "active", "exited", "hiring"] as const;
export type CompareSort = (typeof COMPARE_SORTS)[number];

export type ExploreState = {
  filters: Filters;
  view: "list" | "compare";
  by: CompareKey;
  /** Null is the group's own order: years newest first, the rest by how many companies. */
  order: CompareSort | null;
  sort: Sort;
  company: number | null;
};
export const startState = (): ExploreState => ({ filters: noFilters(), view: "list", by: "industry", order: null, sort: "new", company: null });

/** Names the address uses for the values of a filter, so a link still means the same after the data changes. */
function slugs(data: ExploreData, key: ListKey): readonly string[] {
  switch (key) {
    case "year": return [];
    case "batch": return data.batches;
    case "industry": return data.industries;
    case "sub": return data.subs;
    case "place": return data.places;
    case "region": return data.regions;
    case "size": return SIZES.map((size) => size.slug);
    case "status": return STATUSES.map((status) => status.slug);
    case "tool": return data.tools.map((tool) => tool.name);
    case "tag": return data.tags;
  }
}

/** The name a value keeps when it leaves this page: in a link, a saved question or a message to the chat. */
export const valueName = (data: ExploreData, key: ListKey, value: number) => (key === "year" ? String(value) : slugs(data, key)[value]);

/** A name from a link or a question as the value it has in this data, or -1. */
export function valueNamed(data: ExploreData, key: ListKey, name: string) {
  if (key === "year") return data.years.includes(Number(name)) ? Number(name) : -1;
  const list = slugs(data, key);
  const exact = list.indexOf(name);
  return exact >= 0 ? exact : list.findIndex((other) => other.toLowerCase() === name.toLowerCase());
}

const PARAM: Record<ListKey, string> = {
  year: "year", batch: "batch", industry: "industry", sub: "sub", place: "city", region: "country", size: "team", status: "status", tool: "tool", tag: "tag",
};

const own = <T extends object>(object: T, key: string | null): key is string & keyof T => key !== null && Object.hasOwn(object, key);

export function readState(data: ExploreData, params: URLSearchParams): ExploreState {
  const state = startState();
  const { filters } = state;
  filters.q = (params.get("q") ?? "").slice(0, 120);
  filters.hiring = params.get("hiring") === "1";
  filters.remote = params.get("remote") === "1";
  for (const key of LIST_KEYS) {
    filters[key] = [...new Set(params.getAll(PARAM[key]).map((name) => valueNamed(data, key, name)))].filter((value) => value >= 0);
  }
  const by = params.get("compare");
  if (by !== null) {
    state.view = "compare";
    state.by = COMPARE_KEYS.find((key) => PARAM[key] === by) ?? "industry";
    state.order = COMPARE_SORTS.find((order) => order === params.get("order")) ?? null;
  }
  const sort = params.get("sort");
  if (own(SORTS, sort)) state.sort = sort;
  const company = Number(params.get("company"));
  state.company = data.byId.has(company) ? company : null;
  return state;
}

export function writeState(data: ExploreData, state: ExploreState): string {
  const params = new URLSearchParams();
  const { filters } = state;
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.hiring) params.set("hiring", "1");
  if (filters.remote) params.set("remote", "1");
  for (const key of LIST_KEYS) for (const value of filters[key]) params.append(PARAM[key], valueName(data, key, value));
  if (state.view === "compare") {
    params.set("compare", PARAM[state.by]);
    if (state.order) params.set("order", state.order);
  }
  if (state.sort !== startState().sort) params.set("sort", state.sort);
  if (state.company !== null) params.set("company", String(state.company));
  return params.toString();
}

/** A link into the page from elsewhere on the site, where its data is not loaded. */
export function exploreHref(filters: Partial<Record<ListKey, string | number>> = {}) {
  const params = new URLSearchParams();
  for (const key of LIST_KEYS) if (filters[key] !== undefined) params.set(PARAM[key], String(filters[key]));
  const text = params.toString();
  return text ? `/explore?${text}` : "/explore";
}

// --- Lists and summaries -------------------------------------------------------------------

export function sortCompanies(companies: Company[], sort: Sort) {
  const newest = (a: Company, b: Company) => b.batch - a.batch || b.team - a.team;
  const order: Record<Sort, (a: Company, b: Company) => number> = {
    // YC's own list of top companies by team, then the rest newest first with closed companies last.
    top: (a, b) => Number(b.top) - Number(a.top) || (a.top ? b.team - a.team : 0)
      || Number(a.status === CLOSED) - Number(b.status === CLOSED) || newest(a, b),
    new: newest,
    team: (a, b) => b.team - a.team,
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return [...companies].sort((a, b) => order[sort](a, b) || a.id - b.id);
}

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const isExit = (company: Company) => company.status !== ACTIVE && company.status !== CLOSED;

export type Summary = { companies: number; active: number; exited: number; hiring: number; team: number | null };

export function summarize(companies: Company[]): Summary {
  const teams = companies.map((company) => company.team).filter((team) => team > 0).sort((a, b) => a - b);
  return {
    companies: companies.length,
    active: share(companies.filter((company) => company.status === ACTIVE).length, companies.length),
    exited: share(companies.filter(isExit).length, companies.length),
    hiring: share(companies.filter((company) => company.hiring).length, companies.length),
    team: teams.length > 0 ? teams[Math.floor((teams.length - 1) / 2)] : null,
  };
}

export type YearBar = { year: number; total: number; active: number; exited: number; closed: number };

export function yearBars(data: ExploreData, companies: Company[]): YearBar[] {
  const bars = new Map(data.years.map((year) => [year, { year, total: 0, active: 0, exited: 0, closed: 0 }]));
  for (const company of companies) {
    const bar = bars.get(company.year);
    if (!bar) continue;
    bar.total += 1;
    bar[company.status === ACTIVE ? "active" : company.status === CLOSED ? "closed" : "exited"] += 1;
  }
  return [...bars.values()];
}

/** Each filter that leaves something when it alone is taken away, the most useful first. */
export function waysOut(data: ExploreData, filters: Filters) {
  return activeFilters(data, filters)
    .map((filter) => ({ ...filter, count: countMatches(data, toggleFilter(data, filters, filter.key, filter.value)) }))
    .filter((filter) => filter.count > 0)
    .sort((a, b) => b.count - a.count);
}

export type CompareRow = {
  value: number;
  count: number;
  /** Of every company compared. */
  share: number;
  active: number;
  exited: number;
  hiring: number;
  /** Share of each year's companies, or null in a year with too few to say. */
  trend: (number | null)[];
  before: number;
  now: number;
  change: number;
};
export type Comparison = {
  rows: CompareRow[];
  /** How many companies the shares are out of. */
  base: number;
  years: number[];
  before: [number, number];
  now: number;
  /** Both periods have enough companies to compare. */
  hasTrend: boolean;
  allActive: boolean;
};

const MIN_YEAR = 5;
const MIN_PERIOD = 20;

export function compareGroups(data: ExploreData, matches: Company[], by: CompareKey): Comparison {
  // A company that publishes no list of tools says nothing about which tools are common.
  const base = by === "tool" ? matches.filter((company) => company.hasToolList) : matches;
  const now = data.latestYear;
  const before: [number, number] = [now - 5, now - 4];
  const years = Array.from({ length: 15 }, (_, index) => now - 14 + index);
  const perYear = countBy(base, "year");
  const inBefore = (company: Company) => company.year === before[0] || company.year === before[1];
  const beforeTotal = (perYear.get(before[0]) ?? 0) + (perYear.get(before[1]) ?? 0);
  const nowTotal = perYear.get(now) ?? 0;

  const groups = new Map<number, Company[]>();
  for (const company of base) {
    for (const value of valuesOf(company, by)) {
      const group = groups.get(value);
      if (group) group.push(company);
      else groups.set(value, [company]);
    }
  }
  // Groups of a few companies give shares that mean nothing, unless few is all there is.
  const smallest = Math.min(5, base.length / 20);
  const rows = [...groups].filter(([, group]) => group.length >= smallest).map(([value, group]): CompareRow => {
    const { active, exited, hiring } = summarize(group);
    const ofYear = countBy(group, "year");
    const was = share(group.filter(inBefore).length, beforeTotal);
    const is = share(ofYear.get(now) ?? 0, nowTotal);
    return {
      value, active, exited, hiring, count: group.length, share: share(group.length, base.length),
      trend: years.map((year) => ((perYear.get(year) ?? 0) >= MIN_YEAR ? share(ofYear.get(year) ?? 0, perYear.get(year)!) : null)),
      before: was, now: is, change: is - was,
    };
  });
  return {
    rows, base: base.length, years, before, now,
    hasTrend: by !== "year" && beforeTotal >= MIN_PERIOD && nowTotal >= MIN_PERIOD,
    allActive: base.every((company) => company.status === ACTIVE),
  };
}

export function sortGroups(comparison: Comparison, by: CompareKey, order: CompareSort | null): { rows: CompareRow[]; order: CompareSort | null } {
  const { rows, hasTrend, allActive } = comparison;
  // A column that is not shown cannot order the table.
  const hidden = ((order === "before" || order === "now" || order === "change") && !hasTrend) || ((order === "active" || order === "exited") && allActive);
  const column = hidden ? null : order;
  if (column === null && by === "year") return { order: null, rows: [...rows].sort((a, b) => b.value - a.value) };
  const key = column ?? "count";
  return { order: key, rows: [...rows].sort((a, b) => b[key] - a[key] || b.count - a.count) };
}

// --- Questions to start from ---------------------------------------------------------------

/** The count is null where the answer is a comparison, not a list of companies. */
export type Question = { text: string; state: ExploreState; count: number | null };

type Ask = { text: string; q?: string; hiring?: true; remote?: true; view?: CompareKey; order?: CompareSort; sort?: Sort } & Partial<Record<ListKey, string[]>>;

const asks = (year: number): { title: string; questions: Ask[] }[] => [
  { title: "Starting a company", questions: [
    { text: "Who already builds for pharmacies?", q: "pharmac" },
    { text: "What happened to past consumer social startups?", sub: ["Consumer|Social"] },
    { text: `What do ${year} AI companies build on?`, tag: ["AI"], year: [String(year)], view: "tool" },
  ] },
  { title: "Investing", questions: [
    { text: "Which industries are growing in YC?", view: "industry", order: "change" },
    { text: "Who has the biggest teams in robotics?", tag: ["Robotics"], status: ["active"], sort: "team" },
    { text: "How did the 2015 batches turn out?", year: ["2015"] },
  ] },
  { title: "Looking for a job", questions: [
    { text: "Who is hiring in New York?", hiring: true, place: ["New York"] },
    { text: "Which remote-friendly teams of 10 or fewer are hiring?", hiring: true, remote: true, size: ["1-5", "6-10"] },
    { text: "Who is hiring past 50 people?", hiring: true, size: ["51-200", "201-1000", "1001"], sort: "team" },
  ] },
  { title: "Selling to startups", questions: [
    { text: "Who uses Stripe?", tool: ["Stripe"], status: ["active"] },
    { text: "Which active healthcare companies have 11 to 50 people?", industry: ["Healthcare"], status: ["active"], size: ["11-25", "26-50"] },
    { text: "Which tools do fintechs pick?", industry: ["Fintech"], view: "tool" },
  ] },
];

/** The ready-made questions this data can answer. Each is only a set of filters the reader can then change. */
export function starterQuestions(data: ExploreData): { title: string; questions: Question[] }[] {
  return asks(data.latestYear).map(({ title, questions }) => ({
    title,
    questions: questions.flatMap((ask): Question[] => {
      const state = startState();
      state.filters.q = ask.q ?? "";
      state.filters.hiring = ask.hiring ?? false;
      state.filters.remote = ask.remote ?? false;
      if (ask.view) Object.assign(state, { view: "compare", by: ask.view, order: ask.order ?? null });
      if (ask.sort) state.sort = ask.sort;
      for (const key of LIST_KEYS) {
        const values = (ask[key] ?? []).map((name) => valueNamed(data, key, name));
        if (values.includes(-1)) return [];
        state.filters[key] = values;
      }
      const count = countMatches(data, state.filters);
      return count > 0 ? [{ text: ask.text, state, count: ask.view ? null : count }] : [];
    }),
  })).filter((group) => group.questions.length > 0);
}
