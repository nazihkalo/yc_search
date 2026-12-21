import assert from "node:assert/strict";
import test from "node:test";

import { bisectQuarters, isReliable, pageMarkdown, quarterly, tableRows } from "../lib/stack/history";

test("one capture per quarter, the last of each, from 2020 on", () => {
  const rows = ["20191201000000", "20200105000000", "20200320000000", "20200401000000", "20211231000000"].map((timestamp) => ({ timestamp, original: "x" }));
  assert.deepEqual(quarterly(rows).map((row) => row.timestamp), ["20200320000000", "20200401000000", "20211231000000"]);
});

test("a stable page costs two reads; a change is narrowed to the quarter it happened", async () => {
  const reads: number[] = [];
  const stable = await bisectQuarters(12, async (i) => { reads.push(i); return "same"; }, (a, b) => a === b, 10);
  assert.deepEqual([...stable.keys()].sort((a, b) => a - b), [0, 11]);
  const changedAt = 7; // quarters 7 and on list a new vendor
  const changed = await bisectQuarters(12, async (i) => (i >= changedAt ? "new" : "old"), (a, b) => a === b, 10);
  const read = [...changed.keys()].sort((a, b) => a - b);
  assert.ok(read.includes(changedAt - 1) && read.includes(changedAt), `reads ${read} bracket the change`);
  assert.ok(read.length <= 6);
});

test("reads stop at the cap", async () => {
  const results = await bisectQuarters(40, async (i) => i, (a, b) => a === b, 10);
  assert.equal(results.size, 10);
});

test("tables become pipe rows the extractor and the row count read", () => {
  const markdown = pageMarkdown("<body><table><tr><th>Entity</th><th>Purpose</th></tr><tr><td>Stripe</td><td>Payments</td></tr></table><ul><li>Okta</li></ul></body>");
  assert.ok(markdown.includes("| Entity | Purpose |") && markdown.includes("| Stripe | Payments |") && markdown.includes("- Okta"));
  assert.equal(tableRows(markdown), 2);
});

test("a long table that yields few vendors is a misread, not a short list", () => {
  assert.equal(isReliable({ vendors: 3, tableRows: 62 }), false); // LivePerson, 2020
  assert.equal(isReliable({ vendors: 13, tableRows: 33 }), true); // Telnyx, 2023: a shorter list
  assert.equal(isReliable({ vendors: 2, tableRows: null }), false);
  assert.equal(isReliable({ vendors: 12, tableRows: null }), true);
});
