import assert from "node:assert/strict";
import { test } from "node:test";

import { chatContextSchema, contextCompanyIds, contextNote, parseChatContext, searchFilters } from "../lib/agent/context";
import { buildPayload, type ExploreCompanyRow, type ExploreToolRow } from "../lib/explore";
import {
  type Answer, answerText, canCompare, contextFor, filtersBeside, labelOf, readToken, restoreSubject, storeSubject, type Subject, suggestionsFor,
} from "../lib/explore-ask";
import { type Filters, type FilterKey, LIST_KEYS, noFilters, readPayload, toggleFilter, valueNamed } from "../lib/explore-data";

// 240 companies over 2015-2026: Fintech takes over from 2024, half of everything before 2020 has closed.
const companies = Array.from({ length: 240 }, (_, index): ExploreCompanyRow => {
  const year = 2015 + (index % 12);
  const fintech = index % 24 < (year >= 2024 ? 24 : 4);
  return {
    id: index + 1, name: `Company ${index + 1}`, one_liner: "Does a thing", batch: `${index % 2 ? "Summer" : "Winter"} ${year}`,
    status: year < 2020 && index % 24 < 12 ? "Inactive" : index % 10 === 0 ? "Acquired" : "Active",
    industry: fintech ? "Fintech" : "B2B", subindustry: fintech ? "Fintech -> Payments" : "B2B -> Sales", tags: fintech ? '["Payments"]' : '["SaaS","AI"]',
    regions: '["United States of America"]', all_locations: index % 3 ? "New York, NY, USA" : "London, England, United Kingdom",
    team_size: (index % 30) + 1, is_hiring: index % 5 < 2 ? 1 : 0, top_company: 0, logo: null, website: null,
  };
});
const tools = companies.filter((row) => row.id % 2).flatMap((row): ExploreToolRow[] => ["Stripe", "Linear"].filter((name) => name === "Stripe" || row.id % 3 === 0)
  .map((name) => ({ company_id: row.id, vendor_id: name, name, domain: `${name.toLowerCase()}.com`, category: "payments" })));
const data = readPayload(JSON.parse(JSON.stringify(buildPayload(companies, tools))));
const on = (...choices: [FilterKey, string][]): Filters => choices.reduce(
  (filters, [key, name]) => toggleFilter(data, filters, key, key === "hiring" || key === "remote" || key === "q" ? 0 : valueNamed(data, key, name)), noFilters());
const group = (key: (typeof LIST_KEYS)[number], name: string): Subject => ({ kind: "filter", key, value: valueNamed(data, key, name) });
const answers = (filters: Filters, ...subjects: Subject[]) =>
  Object.fromEntries(suggestionsFor(data, filters, subjects).flatMap((item) => ("answer" in item ? [[item.id, item.answer()]] : []))) as Record<string, Answer>;
const count = (test: (row: ExploreCompanyRow) => boolean) => companies.filter(test).length;

test("a mark on the page reads back as its subject, and nonsense as none", () => {
  const filters = { ...noFilters(), q: " pay " };
  assert.deepEqual(readToken(data, filters, "year:2021"), { kind: "filter", key: "year", value: 2021 });
  assert.deepEqual(readToken(data, filters, "company:5"), { kind: "company", id: 5 });
  assert.deepEqual(readToken(data, filters, "q:0"), { kind: "filter", key: "q", value: 0, text: "pay" });
  for (const token of ["company:9999", "stat:toString", "constructor:0", "question:9.9", ""]) assert.equal(readToken(data, filters, token), null);
});

test("a subject survives being stored by name", () => {
  const subjects: Subject[] = [group("tool", "Stripe"), group("sub", "Fintech|Payments"), group("year", "2021"), { kind: "company", id: 3 }, { kind: "stat", stat: "team" }, { kind: "filter", key: "hiring", value: 0 }];
  for (const subject of subjects) assert.deepEqual(restoreSubject(data, JSON.parse(JSON.stringify(storeSubject(data, subject)))), subject);
  for (const bad of [null, {}, { kind: "filter", key: "tool", value: "Gone" }, { kind: "filter", key: "constructor" }, { kind: "company", id: "x" }]) assert.equal(restoreSubject(data, bad), null);
});

test("answers count within the filters, and across YC without them", () => {
  const fintech = group("industry", "Fintech");
  const isFintech = (row: ExploreCompanyRow) => row.industry === "Fintech";
  const total = (answer: Answer) => answer.table!.rows[0][1];
  assert.equal(total(answers(noFilters(), fintech).stands_out), String(count(isFintech)));
  const london = on(["place", "London"]);
  assert.equal(total(answers(london, fintech).stands_out), String(count((row) => isFintech(row) && row.all_locations!.startsWith("London"))));
  // Another choice of the same kind gives way to the subject.
  assert.equal(total(answers(on(["industry", "B2B"]), fintech).stands_out), String(count(isFintech)));
  // Tools add up instead.
  assert.deepEqual(filtersBeside(data, on(["tool", "Linear"], ["tool", "Stripe"]), [group("tool", "Stripe")]).map((filter) => filter.label), ["Uses Linear"]);
});

test("a question about one year follows the filters", () => {
  const all = answers(noFilters(), group("year", "2016")).other_years;
  const filtered = answers(on(["industry", "Fintech"]), group("year", "2016")).other_years;
  assert.notEqual(all.lead, filtered.lead);
});

test("an answer never restates what was picked", () => {
  const labels = (answer: Answer) => answer.table!.rows.map((row) => row[0]);
  assert.ok(!labels(answers(noFilters(), { kind: "filter", key: "hiring", value: 0 }).stands_out).includes("Hiring now"));
  const closed = labels(answers(noFilters(), group("status", "closed")).stands_out);
  assert.ok(!closed.includes("Still active") && !closed.includes("Acquired or public"));
  // "Payments" tags every fintech here, and "Fintech" is the industry picked: only the first is news.
  assert.doesNotMatch(answerText(data, answers(on(["industry", "Fintech"]), { kind: "stat", stat: "companies" }).against_yc), /Fintech is/);
  // The figure a filter fixed is not split by year.
  assert.equal(answers(on(["hiring", ""]), { kind: "stat", stat: "hiring" }).by_year, undefined);
  assert.ok(answers(noFilters(), { kind: "stat", stat: "hiring" }).by_year);
  // With every company in the set there is nothing to hold it against.
  assert.equal(answers(noFilters(), { kind: "stat", stat: "companies" }).against_yc, undefined);
});

test("growth says which way the share went, and is not asked inside a single year", () => {
  assert.match(answers(noFilters(), group("industry", "Fintech")).growing.lead!, /rising/);
  assert.match(answers(noFilters(), group("industry", "B2B")).growing.lead!, /falling/);
  assert.equal(answers(on(["year", "2021"]), group("industry", "Fintech")).growing, undefined);
});

test("every question on offer has an answer, for everything on the page and with filters on", () => {
  const subjects: Subject[] = [
    ...LIST_KEYS.flatMap((key) => [...new Set(data.companies.flatMap((company) => (key === "tag" || key === "tool" || key === "place" || key === "region" ? company[`${key}s`] : [company[key]])))]
      .filter((value) => value >= 0).slice(0, 4).map((value): Subject => ({ kind: "filter", key, value }))),
    { kind: "company", id: 1 }, { kind: "company", id: 2 }, { kind: "filter", key: "q", value: 0, text: "company" }, { kind: "filter", key: "hiring", value: 0 },
    ...(["companies", "active", "exited", "hiring", "team"] as const).map((stat): Subject => ({ kind: "stat", stat })),
  ];
  for (const filters of [noFilters(), on(["industry", "Fintech"], ["hiring", ""]), on(["year", "2016"]), on(["size", "1-5"], ["place", "London"])]) {
    for (const subject of subjects) {
      const offered = suggestionsFor(data, filters, [subject]);
      assert.ok(offered.length <= 3);
      for (const item of offered) {
        const text = "answer" in item ? answerText(data, item.answer()) : "similar";
        assert.ok(text.length > 5 && !/NaN|undefined|Infinity|null/.test(text), `${labelOf(data, subject)}: ${item.text}: ${text}`);
      }
      assert.equal(chatContextSchema.safeParse(contextFor(data, filters, [subject])).success, true, labelOf(data, subject));
    }
  }
});

test("only like can be compared with like", () => {
  const company: Subject = { kind: "company", id: 1 };
  assert.ok(canCompare(group("year", "2016"), group("industry", "Fintech")));
  assert.ok(canCompare(company, { kind: "company", id: 2 }));
  assert.ok(!canCompare(company, company));
  assert.ok(!canCompare(company, group("year", "2016")));
  assert.ok(!canCompare({ kind: "stat", stat: "team" }));
  const { compare } = answers(on(["year", "2021"]), group("year", "2016"), group("year", "2025"));
  assert.deepEqual(compare.table!.rows[0], ["Companies", "20", "20"]);
});

test("the chat gets the same companies as filters it can search with", () => {
  const filters = on(["place", "London"], ["year", "2024"], ["year", "2025"], ["hiring", ""]);
  const context = contextFor(data, filters, [group("industry", "Fintech")], { question: "q".repeat(300), answer: "a".repeat(3000) });
  const parsed = parseChatContext({ context: JSON.parse(JSON.stringify(context)) });
  assert.ok(parsed?.kind === "explore");
  assert.equal(parsed.label, "Fintech within 4 filters");
  const note = contextNote(parsed);
  assert.match(note, /"ycOnly":true,"batchFrom":"2024","batchTo":"2025","industries":\["Fintech"\],"locations":\["London"\],"isHiring":true/);
  assert.ok(contextCompanyIds(parsed).length > 0, "a short list is sent whole");
  assert.equal(contextCompanyIds(contextFor(data, noFilters(), [{ kind: "stat", stat: "companies" }])).length, 0);
  const pair = contextFor(data, noFilters(), [{ kind: "company", id: 1 }, { kind: "company", id: 2 }]);
  assert.deepEqual(contextCompanyIds(pair), [1, 2]);
});

test("what the search cannot express is said in words", () => {
  const { input, rest } = searchFilters({ tags: ["AI", "SaaS"], cities: ["London"], regions: ["Germany"], teamSizes: [[1, 5], [1001, 0]], years: [2019, 2021], remote: true });
  assert.deepEqual(input.tags, ["AI"]);
  assert.equal(input.locations, undefined);
  assert.equal(input.teamSizeMax, undefined);
  assert.equal(input.batches?.length, 8);
  assert.deepEqual(rest, ["based in any of London, Germany", "team size in 1-5 or 1001 or more", "also tagged SaaS"]);
  assert.deepEqual(searchFilters({ teamSizes: [[11, 25], [26, 50]] }), { input: { ycOnly: true, teamSizeMin: 11, teamSizeMax: 50 }, rest: [] });
});
