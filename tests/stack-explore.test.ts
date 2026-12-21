import assert from "node:assert/strict";
import test from "node:test";

import { GAP_MIN_COMPANIES, generationYears, pickGap, pickRaces, type GapVendor } from "../lib/stack/explore";

const vendor = (id: number, name: string, young: number, old: number): GapVendor => ({ id, name, slug: null, domain: null, young, old });
const data = (vendors: GapVendor[]) => ({ youngFrom: 2022, oldUntil: 2015, young: 1000, old: 2000, dated: 4000, vendors });

test("the generations are the last five calendar years and anything more than ten years older", () => {
  assert.deepEqual(generationYears(new Date("2026-12-21T00:00:00Z")), { youngFrom: 2022, oldUntil: 2015 });
});

test("tools are split by which generation's share is higher, not by raw counts", () => {
  // 100 of 1,000 young is 10%; 150 of 2,000 old is 7.5%. More old companies, yet it leans young.
  const gap = pickGap(data([vendor(1, "Leans young", 100, 150), vendor(2, "Leans old", 20, 300)]))!;
  assert.deepEqual(gap.young.map((row) => row.name), ["Leans young"]);
  assert.deepEqual(gap.old.map((row) => row.name), ["Leans old"]);
  assert.equal(gap.young[0].youngShare, 0.1);
  assert.equal(gap.old[0].oldShare, 0.15);
});

test("each side keeps the strongest leans, listed by share, on an axis ending at the next ten percent", () => {
  const gap = pickGap(data([vendor(1, "Big", 330, 160), vendor(2, "Sharp", 90, 2), vendor(3, "Mild", 60, 100), vendor(4, "Legacy", 5, 190), vendor(5, "Older", 30, 180)]), 2)!;
  assert.deepEqual(gap.young.map((row) => row.name), ["Big", "Sharp"]);
  assert.deepEqual(gap.old.map((row) => row.name), ["Legacy", "Older"]);
  assert.equal(gap.max, 0.4);
});

test("a tool with too few companies across both generations is left out", () => {
  const gap = pickGap(data([vendor(1, "Tiny", GAP_MIN_COMPANIES - 2, 1), vendor(2, "Enough", GAP_MIN_COMPANIES, 0)]))!;
  assert.deepEqual(gap.young.map((row) => row.name), ["Enough"]);
});

test("there is no gap to show without companies in both generations, or without any qualifying tool", () => {
  assert.equal(pickGap({ ...data([vendor(1, "A", 100, 0)]), old: 0 }), null);
  assert.equal(pickGap(data([vendor(1, "A", 3, 4)])), null);
});

const category = (...counts: number[]) => counts.map((companies) => ({ companies }));

test("races are the categories whose runner-up is closest, and need four vendors, a supported runner-up and a leader that is not a household name", () => {
  const races = pickRaces(new Map([
    ["tight", category(50, 49, 30, 20)], ["loose", category(100, 20, 15, 10)], ["three-vendors", category(40, 39, 38)], ["thin", category(12, 11, 10, 9)], ["close", category(60, 50, 40, 30)], ["household", category(1900, 1700, 90, 70)],
  ]), 0, 2, 2);
  assert.deepEqual(races, ["tight", "close"]);
});

test("the featured races move through the pool week by week and never repeat within a week", () => {
  const pool = new Map(Array.from({ length: 5 }, (_, i) => [`c${i}`, category(100, 99 - i, 50, 40)] as const));
  assert.deepEqual(pickRaces(pool, 0, 3, 5), ["c0", "c1", "c2"]);
  assert.deepEqual(pickRaces(pool, 1, 3, 5), ["c3", "c4", "c0"]);
  assert.equal(new Set(pickRaces(pool, 7, 3, 5)).size, 3);
});
