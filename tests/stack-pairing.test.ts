import assert from "node:assert/strict";
import test from "node:test";

import { PAIR_MIN_CUSTOMERS, pairAxis, pickPairs, type PairedVendor } from "../lib/stack/pairing";

const vendor = (id: number, name: string, shared: number): PairedVendor => ({ id, name, slug: null, domain: null, category: "cloud", shared });
const base = (totals: [number, number][]) => ({ companies: 10000, totals: new Map(totals) });

test("tools are ranked by how much more common they are among the customers, not by how many share them", () => {
  // Of 200 customers: 120 use the giant (60% against 50% of everyone), 30 use the niche tool (15% against 1%).
  const pairs = pickPairs([vendor(1, "Giant", 120), vendor(2, "Niche", 30), vendor(3, "Mid", 40)], 200, base([[1, 5000], [2, 100], [3, 500]]))!;
  assert.deepEqual(pairs.rows.map((row) => row.name), ["Niche", "Mid"]);
  assert.equal(pairs.rows[0].share, 0.15);
  assert.equal(pairs.rows[0].baseline, 0.01);
  assert.equal(Math.round(pairs.rows[0].lift), 15);
  assert.equal(pairs.customers, 200);
});

test("a small overlap is left out however lopsided it is", () => {
  // Six of a tool's six users is striking, but six companies of 1,000 is under three percent.
  assert.equal(pickPairs([vendor(1, "Tiny", 6)], 1000, base([[1, 6]])), null);
  // For a small vendor the floor is five companies.
  assert.equal(pickPairs([vendor(1, "Tiny", 4)], 40, base([[1, 4]])), null);
  assert.deepEqual(pickPairs([vendor(1, "Tiny", 5)], 40, base([[1, 5]]))!.rows.map((row) => row.name), ["Tiny"]);
});

test("a vendor with too few customers that have another tool shows no pairings", () => {
  assert.equal(pickPairs([vendor(1, "Any", 10)], PAIR_MIN_CUSTOMERS - 1, base([[1, 20]])), null);
  assert.notEqual(pickPairs([vendor(1, "Any", 10)], PAIR_MIN_CUSTOMERS, base([[1, 20]])), null);
});

test("a tool missing from the cached totals is never counted below its own overlap", () => {
  const pairs = pickPairs([vendor(1, "New", 50)], 100, base([]))!;
  assert.equal(pairs.rows[0].total, 50);
  assert.equal(pairs.rows[0].baseline, 0.005);
});

test("the list is capped, and the axis ends just past the largest share", () => {
  const many = Array.from({ length: 12 }, (_, i) => vendor(i + 1, `Tool ${i + 1}`, 20 + i));
  const pairs = pickPairs(many, 100, base(many.map((item) => [item.id, 100])), 8)!;
  assert.equal(pairs.rows.length, 8);
  assert.equal(pairs.rows[0].name, "Tool 12");
  assert.deepEqual({ max: pairs.max, step: pairs.step }, { max: 0.4, step: 0.1 });
});

test("axis steps keep to at most six ticks", () => {
  assert.deepEqual(pairAxis(0.16), { max: 0.2, step: 0.05 });
  assert.deepEqual(pairAxis(0.085), { max: 0.1, step: 0.02 });
  assert.deepEqual(pairAxis(0.6), { max: 0.6, step: 0.1 });
  assert.deepEqual(pairAxis(0.97), { max: 1, step: 0.2 });
});
