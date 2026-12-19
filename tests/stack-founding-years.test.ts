import assert from "node:assert/strict";
import test from "node:test";

import { buildFoundingChart, defaultNamed, foldSeries, MAX_NAMED, YEAR_GROUPS } from "../lib/stack/founding-years";

const ranked = [{ id: 1, name: "Stripe" }, { id: 2, name: "PayPal" }, { id: 3, name: "Orb" }, { id: 4, name: "Lago" }, { id: 5, name: "Metronome" }, { id: 6, name: "Chargebee" }];
const row = (vendor_id: number, year: number, companies: number, batch_dated = false) => ({ vendor_id, name: "", year, batch_dated, companies });

const sample = () => buildFoundingChart(ranked, [row(1, 2008, 20), row(5, 2008, 3), row(6, 2008, 2), row(2, 2014, 10), row(1, 2024, 15)],
  [{ year: 2008, batch_dated: false, companies: 22 }, { year: 2014, batch_dated: false, companies: 10 }, { year: 2024, batch_dated: true, companies: 15 }])!;

test("vendors past the fourth fold into Other at first when there are more than five, in ranking order", () => {
  const full = sample();
  assert.deepEqual(full.series.map((series) => series.name), ["Stripe", "PayPal", "Orb", "Lago", "Metronome", "Chargebee"]);
  assert.equal(defaultNamed(full), 4);
  const chart = foldSeries(full, defaultNamed(full));
  assert.deepEqual(chart.series.map((series) => series.name), ["Stripe", "PayPal", "Orb", "Lago", "Other"]);
  assert.deepEqual(chart.groups[0].counts, [20, 0, 0, 0, 5]);
  assert.equal(chart.groups[0].links, 25);
  assert.equal(chart.groups[0].companies, 22);
});

test("naming more vendors takes them out of Other without moving the rest", () => {
  const full = sample();
  const five = foldSeries(full, 5);
  assert.deepEqual(five.series.map((series) => series.name), ["Stripe", "PayPal", "Orb", "Lago", "Metronome", "Other"]);
  assert.deepEqual(five.groups[0].counts, [20, 0, 0, 0, 3, 2]);
  assert.equal(foldSeries(full, 6), full);
  assert.deepEqual(foldSeries(full, 0).series.map((series) => series.name), ["Stripe", "Other"]);
});

test("vendors past the palette stay in Other however many are named", () => {
  const many = Array.from({ length: MAX_NAMED + 2 }, (_, index) => ({ id: index + 1, name: `V${index + 1}` }));
  const full = buildFoundingChart(many, [...many.map(({ id }) => row(id, 2008, 4)), row(1, 2014, 10), row(1, 2024, 10)], [])!;
  assert.equal(full.series.length, MAX_NAMED + 1);
  assert.equal(full.series.at(-1)!.id, null);
  assert.equal(full.groups[0].counts.at(-1), 8);
  assert.deepEqual(foldSeries(full, MAX_NAMED - 1).groups[0].counts.at(-1), 12);
  assert.equal(foldSeries(full, MAX_NAMED), full);
});

test("five or fewer vendors are all named at first", () => {
  assert.equal(defaultNamed(buildFoundingChart(ranked.slice(0, 5), [row(1, 2008, 20), row(2, 2014, 10), row(1, 2024, 15)], [])!), 5);
});

test("years land in their group, and the recent batch-dated share is reported", () => {
  const chart = buildFoundingChart(ranked.slice(0, 2), [row(1, 2009, 10), row(1, 2010, 10), row(2, 2019, 10), row(1, 2026, 10)],
    [{ year: 2009, batch_dated: false, companies: 10 }, { year: 2010, batch_dated: false, companies: 10 }, { year: 2019, batch_dated: false, companies: 4 }, { year: 2019, batch_dated: true, companies: 6 }, { year: 2026, batch_dated: true, companies: 10 }])!;
  const at = (label: string) => chart.groups[YEAR_GROUPS.findIndex((group) => group.label === label)];
  assert.equal(at("≤2009").links, 10);
  assert.equal(at("2010–12").links, 10);
  assert.equal(at("2019–20").batchDated, 6);
  assert.equal(at("2026").links, 10);
  assert.equal(chart.batchDatedRecent, 0.8);
  assert.deepEqual(chart.series.map((series) => series.name), ["Stripe", "PayPal"]);
});

test("too little data, or data in too few year groups, draws no chart", () => {
  assert.equal(buildFoundingChart(ranked, [row(1, 2024, 5), row(2, 2023, 5)], []), null);
  assert.equal(buildFoundingChart(ranked, [row(1, 2024, 40), row(2, 2023, 40)], []), null);
});
