import assert from "node:assert/strict";
import test from "node:test";

import { OVERLAP_MIN_SHARED, OVERLAP_MIN_TOOLS, rankOverlap, type OverlapCandidate } from "../lib/stack/overlap";

const candidate = (id: number, shared: number, total: number, sharedWeight: number, totalWeight: number): OverlapCandidate => ({ id, shared, total, sharedWeight, totalWeight });
const own = { tools: 20, weight: 60 };

test("sharing uncommon tools ranks above sharing more tools that everyone uses", () => {
  // Company 1 shares ten common tools (weight 1 each); company 2 shares five rare ones (weight 5 each). Both have 20 tools.
  const ranked = rankOverlap([candidate(1, 10, 20, 10, 60), candidate(2, 5, 20, 25, 60)], own);
  assert.deepEqual(ranked.map((row) => row.id), [2, 1]);
  assert.equal(ranked[0].score, 25 / (60 + 60 - 25));
});

test("a much larger stack does not win by sharing the same tools", () => {
  // Same shared tools; one company has 20 tools, the other 200.
  const ranked = rankOverlap([candidate(1, 8, 200, 24, 600), candidate(2, 8, 20, 24, 60)], own);
  assert.deepEqual(ranked.map((row) => row.id), [2, 1]);
});

test("too few shared tools, or too few of the company's own, list nothing", () => {
  assert.deepEqual(rankOverlap([candidate(1, OVERLAP_MIN_SHARED - 1, 5, 30, 40)], own), []);
  assert.equal(rankOverlap([candidate(1, OVERLAP_MIN_SHARED, 5, 30, 40)], own).length, 1);
  assert.deepEqual(rankOverlap([candidate(1, 4, 5, 30, 40)], { tools: OVERLAP_MIN_TOOLS - 1, weight: 30 }), []);
});

test("the list is capped, and ties fall to more shared tools, then a stable order", () => {
  const ranked = rankOverlap([candidate(3, 4, 10, 12, 30), candidate(2, 4, 10, 12, 30), candidate(1, 6, 10, 12, 30), candidate(4, 3, 10, 3, 30)], own, 3);
  assert.deepEqual(ranked.map((row) => row.id), [1, 2, 3]);
});
