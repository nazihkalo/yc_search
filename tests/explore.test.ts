import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLogos, buildPayload, citiesOf, type ExploreCompanyRow, type ExploreToolRow } from "../lib/explore";
import {
  activeFilters, compareGroups, countBy, countMatches, drillInto, exploreHref, type Filters, noFilters, readLogos, readPayload, readState, select,
  sortCompanies, sortGroups, starterQuestions, startState, summarize, toggleFilter, valueNamed, waysOut, writeState, yearBars,
} from "../lib/explore-data";

const row = (id: number, over: Partial<ExploreCompanyRow> = {}): ExploreCompanyRow => ({
  id, name: `Company ${id}`, one_liner: null, batch: "Winter 2021", status: "Active", industry: "B2B", subindustry: "B2B", tags: "[]", regions: "[]",
  all_locations: null, team_size: null, is_hiring: 0, top_company: 0, logo: null, website: null, ...over,
});
const tool = (company_id: number, name: string, domain: string | null = `${name.toLowerCase()}.com`): ExploreToolRow =>
  ({ company_id, vendor_id: name, name, domain, category: "payments" });

const companies = [
  row(1, { name: "Pillar", one_liner: "Software for pharmacies", industry: "Healthcare", subindustry: "Healthcare -> Healthcare IT", all_locations: "New York, NY, USA; Remote", regions: '["United States of America","Partly Remote"]', team_size: 8, is_hiring: 1, tags: '["AI","Health, Wellness"]' }),
  row(2, { name: "Retailer", one_liner: "Shops", batch: "Summer 2021", industry: "B2B", subindustry: "B2B -> Retail", team_size: 60, is_hiring: 1, all_locations: "New York City, NY, USA" }),
  row(3, { name: "Dropbox", batch: "Summer 2007", status: "Public", industry: "B2B", subindustry: "B2B -> Productivity", team_size: 3000, top_company: 1, all_locations: "San Francisco, CA, USA" }),
  row(4, { name: "Gone", batch: "Winter 2026", status: "Inactive", industry: "Fintech", subindustry: "Fintech -> Payments", team_size: 0 }),
  row(5, { name: "Sold", batch: "Fall 2026", status: "Acquired", industry: "Fintech", subindustry: "Fintech -> Payments", team_size: 2, all_locations: "MH, India" }),
  row(6, { name: "Early", batch: "Unspecified", industry: "Unspecified", subindustry: null, tags: "broken" }),
];
const toolRows = [...[1, 2, 5].map((id) => tool(id, "Stripe")), ...[1, 2].map((id) => tool(id, "Rare")), ...[1, 2, 5].map((id) => tool(id, "We keep your data very safe", null))];
const data = readPayload(JSON.parse(JSON.stringify(buildPayload(companies, toolRows))));
const filters = (over: Partial<Filters>): Filters => ({ ...noFilters(), ...over });
const ids = (over: Partial<Filters>) => select(data, filters(over)).matches.map((company) => company.id);
const named = (key: Parameters<typeof valueNamed>[1], name: string) => valueNamed(data, key, name);

test("the payload keeps YC's facts and drops what is not one", () => {
  assert.deepEqual(data.batches, ["Summer 2007", "Winter 2021", "Summer 2021", "Winter 2026", "Fall 2026"]);
  assert.deepEqual(data.tools.map((item) => item.name), ["Stripe"]); // two users is too few, and a sentence is not a tool
  assert.deepEqual(data.places, ["New York", "San Francisco"]);
  assert.deepEqual(data.regions, ["United States of America"]);
  assert.equal(data.byId.get(1)!.remote, 1);
  const early = data.byId.get(6)!;
  assert.deepEqual([early.batch, early.year, early.industry, early.sub, early.size, early.tags], [-1, 0, -1, -1, -1, []]);
  assert.equal(data.byId.get(4)!.size, -1);
  assert.deepEqual(citiesOf("San Francisco Bay Area, CA, USA; San Francisco, CA, USA; CA, USA; Remote"), ["San Francisco"]);
});

test("nothing scraped or private is in the payload", () => {
  const sent = buildPayload([{ ...companies[0], long_description: "secret", website_text: "secret" } as ExploreCompanyRow], []);
  assert.ok(!JSON.stringify(sent).includes("secret"));
});

test("a company with no logo falls back to its site", () => {
  const logos = readLogos(buildLogos([
    row(1, { logo: "https://bookface-images.s3.amazonaws.com/small_logos/a.png", website: "https://a.com/x" }),
    row(2, { logo: "/company/thumb/missing.png", website: "https://b.com/x" }),
    row(3, { logo: "https://elsewhere.com/c.png" }),
    row(4, { website: "not a url" }),
  ]));
  assert.deepEqual([...logos], [
    [1, { src: "https://bookface-images.s3.amazonaws.com/small_logos/a.png", website: null }],
    [2, { src: null, website: "b.com" }],
    [3, { src: "https://elsewhere.com/c.png", website: null }],
  ]);
});

test("choices in one group widen, and groups narrow", () => {
  assert.deepEqual(ids({ industry: [named("industry", "B2B")] }), [2, 3]);
  assert.deepEqual(ids({ industry: [named("industry", "B2B"), named("industry", "Healthcare")] }), [1, 2, 3]);
  assert.deepEqual(ids({ industry: [named("industry", "B2B"), named("industry", "Healthcare")], hiring: true, place: [named("place", "New York")] }), [1, 2]);
  assert.deepEqual(ids({ place: [named("place", "San Francisco")], region: [0] }), [1, 3]);
  assert.deepEqual(ids({ remote: true }), [1]);
});

test("a sub-industry or batch narrows its own parent only", () => {
  const retail = named("sub", "B2B|Retail");
  assert.deepEqual(ids({ industry: [named("industry", "B2B"), named("industry", "Healthcare")], sub: [retail] }), [1, 2]);
  assert.deepEqual(ids({ year: [2021, 2007], batch: [named("batch", "Summer 2021")] }), [2, 3]);
});

test("text matches the start of words, or a longer part of a name", () => {
  assert.deepEqual(ids({ q: "pharmac" }), [1]);
  assert.deepEqual(ids({ q: "ai" }), [1]); // not "Retailer"
  assert.deepEqual(ids({ q: "box" }), [3]);
  assert.deepEqual(ids({ q: "software PHARMACIES" }), [1]);
  assert.deepEqual(ids({ q: "%%%" }), []);
  assert.equal(ids({ q: "  " }).length, 6);
});

test("a count beside a choice is what choosing it gives", () => {
  const chosen = filters({ industry: [named("industry", "B2B")], hiring: true });
  const selection = select(data, chosen);
  for (const [value, count] of countBy(selection.pool("industry"), "industry")) {
    assert.equal(count, countMatches(data, { ...chosen, industry: [value] }));
  }
  for (const [value, count] of countBy(selection.pool("status"), "status")) assert.equal(count, countMatches(data, { ...chosen, status: [value] }));
});

test("a second tag or tool asks for both", () => {
  const ai = named("tag", "AI");
  const health = named("tag", "Health, Wellness");
  assert.deepEqual(ids({ tag: [ai, health] }), [1]);
  const both = readPayload(buildPayload([row(1, { tags: '["A","B"]' }), row(2, { tags: '["A"]' })], []));
  assert.deepEqual(select(both, filters({ tag: [0, 1] })).matches.map((company) => company.id), [1]);
  for (const [value, count] of countBy(select(both, filters({ tag: [0] })).pool("tag"), "tag")) {
    assert.equal(count, countMatches(both, filters({ tag: [...new Set([0, value])] })));
  }
});

test("opening a compared group lists as many companies as its row said", () => {
  for (const chosen of [filters({}), filters({ industry: [named("industry", "B2B"), named("industry", "Healthcare")], hiring: true }), filters({ tool: [0] }), filters({ year: [2021], batch: [1] })]) {
    for (const by of ["industry", "sub", "tag", "place", "region", "size", "tool", "year"] as const) {
      for (const item of compareGroups(data, select(data, chosen).matches, by).rows) {
        if (by === "year" && chosen.batch.length > 0) continue; // the year gives way to its whole self
        assert.equal(countMatches(data, drillInto(chosen, by, item.value)), item.count, `${by} ${item.value}`);
      }
    }
  }
});

test("dropping an industry or year drops what was inside it", () => {
  const b2b = named("industry", "B2B");
  const next = toggleFilter(data, filters({ industry: [b2b], sub: [named("sub", "B2B|Retail"), named("sub", "Fintech|Payments")] }), "industry", b2b);
  assert.deepEqual([next.industry, next.sub], [[], [named("sub", "Fintech|Payments")]]);
  assert.deepEqual(toggleFilter(data, filters({ year: [2021], batch: [named("batch", "Summer 2021")] }), "year", 2021).batch, []);
});

test("the address holds the whole state by name", () => {
  const state = {
    ...startState(), view: "compare" as const, by: "place" as const, order: "change" as const, sort: "team" as const, company: 3,
    filters: filters({ q: "a & b", hiring: true, tag: [named("tag", "Health, Wellness")], sub: [named("sub", "B2B|Retail")], year: [2021], size: [6], status: [3], tool: [0], region: [0] }),
  };
  assert.deepEqual(readState(data, new URLSearchParams(writeState(data, state))), state);
  assert.equal(writeState(data, startState()), "");
});

test("an address with unknown values still opens", () => {
  const state = readState(data, new URLSearchParams("industry=Nope&industry=fintech&year=1999&team=abc&sort=toString&compare=zzz&company=999"));
  assert.deepEqual(state, { ...startState(), view: "compare", filters: filters({ industry: [named("industry", "Fintech")] }) });
});

test("links from other pages open as filters", () => {
  assert.equal(exploreHref(), "/explore");
  const href = exploreHref({ sub: "B2B|Retail", year: 2021 });
  assert.deepEqual(readState(data, new URLSearchParams(href.split("?")[1])).filters, filters({ sub: [named("sub", "B2B|Retail")], year: [2021] }));
});

test("summary, years and order", () => {
  const all = data.companies;
  assert.deepEqual(summarize(all), { companies: 6, active: 0.5, exited: 2 / 6, hiring: 2 / 6, team: 8 });
  assert.equal(summarize([]).team, null);
  const bars = yearBars(data, all);
  assert.equal(bars.length, 2026 - 2007 + 1);
  assert.deepEqual(bars.at(-1), { year: 2026, total: 2, active: 0, exited: 1, closed: 1 });
  assert.deepEqual(sortCompanies(all, "top").map((company) => company.id), [3, 5, 2, 1, 6, 4]);
  assert.equal(sortCompanies(all, "team")[0].id, 3);
  assert.equal(all[0].id, 1); // sorting leaves the data as it was
});

test("the list starts with the newest batch, and ties keep one order", () => {
  assert.equal(startState().sort, "new");
  assert.equal(readState(data, new URLSearchParams("")).sort, "new");
  assert.equal(writeState(data, { ...startState(), sort: "top" }), "sort=top");
  const tied = readPayload(buildPayload([row(9), row(2), row(5, { team_size: 4 }), row(7, { batch: "Summer 2021" })], []));
  assert.deepEqual(sortCompanies(tied.companies, "new").map((company) => company.id), [7, 5, 2, 9]);
  assert.deepEqual(sortCompanies([...tied.companies].reverse(), "new").map((company) => company.id), [7, 5, 2, 9]);
});

test("years compare newest first, every other group by companies", () => {
  const uneven = readPayload(buildPayload(Array.from({ length: 60 }, (_, index) => row(index, {
    batch: index < 40 ? "Winter 2021" : "Winter 2026", team_size: index < 20 ? 3 : 30, industry: index < 20 ? "B2B" : "Fintech",
  })), []));
  const order = (by: "year" | "size" | "industry", column: "count" | null) =>
    sortGroups(compareGroups(uneven, uneven.companies, by), by, column).rows.map((item) => item.value);
  assert.deepEqual(order("year", null), [2026, 2021]);
  assert.deepEqual(order("year", "count"), [2021, 2026]);
  assert.deepEqual(order("size", null), [3, 0]);
  assert.deepEqual(order("industry", null), [1, 0]);
});

test("only a question answered by a list says how many companies", () => {
  const questions = starterQuestions(data).flatMap((group) => group.questions);
  for (const question of questions) {
    assert.equal(question.count, question.state.view === "compare" ? null : countMatches(data, question.state.filters), question.text);
  }
  assert.ok(questions.some((question) => question.count === null) && questions.some((question) => question.count !== null));
});

test("an empty result says which filter to drop", () => {
  const stuck = filters({ industry: [named("industry", "Healthcare")], status: [3] });
  assert.equal(countMatches(data, stuck), 0);
  assert.deepEqual(waysOut(data, stuck).map((way) => [way.key, way.count]), [["industry", 1], ["status", 1]]);
  assert.equal(activeFilters(data, stuck).length, 2);
});

test("tool shares are out of the companies that publish a list", () => {
  const result = compareGroups(data, data.companies, "tool");
  assert.equal(result.base, 3);
  assert.deepEqual(result.rows.map((item) => [item.value, item.count, item.share]), [[0, 3, 1]]);
});

test("a change compares shares of two periods, and is not offered from a handful", () => {
  assert.equal(compareGroups(data, data.companies, "industry").hasTrend, false);
  const many = readPayload(buildPayload(Array.from({ length: 300 }, (_, index) => row(index, {
    batch: index < 150 ? "Winter 2021" : "Winter 2026", industry: index < 30 || index >= 210 ? "Fintech" : "B2B",
  })), []));
  const result = compareGroups(many, many.companies, "industry");
  assert.deepEqual([result.before, result.now, result.hasTrend], [[2021, 2022], 2026, true]);
  const fintech = result.rows.find((item) => many.industries[item.value] === "Fintech")!;
  assert.deepEqual([fintech.before, fintech.now], [0.2, 0.6]);
  assert.equal(sortGroups(result, "industry", "change").rows[0], fintech);
  assert.deepEqual(sortGroups({ ...result, hasTrend: false }, "industry", "change").order, "count");
  assert.deepEqual(sortGroups(compareGroups(many, many.companies, "year"), "year", null).rows.map((item) => item.value), [2026, 2021]);
  assert.equal(fintech.trend.at(-1), 0.6);
  assert.equal(fintech.trend[0], null); // no companies that year
});

test("a question the data cannot answer is left out", () => {
  const texts = starterQuestions(data).flatMap((group) => group.questions.map((question) => question.text));
  assert.ok(texts.includes("Who is hiring in New York?"));
  assert.ok(!texts.includes("Who has the biggest teams in robotics?"));
});
