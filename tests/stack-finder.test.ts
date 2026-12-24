import assert from "node:assert/strict";
import test from "node:test";

import { csvCell, csvFile, groupParams, isAnyone, many, readGroup, yearsLabel } from "../lib/stack/finder";
import { isStale, monthLabel, strengthOf } from "../lib/stack/freshness";
import { MESSAGE_MAX, readCorrection } from "../lib/stack/corrections";
import { pageInfo } from "../sites/stack/analytics";
import { allow } from "../sites/stack/rate-limit";
import { findHref, inOrder, versusHref } from "../sites/stack/links";

const valid = { sector: (id: string) => id === "sector:ai", list: (id: string) => id === "yc" };

test("a group keeps only known sectors, lists and plausible years, and survives the address", () => {
  const group = readGroup({ sector: "sector:ai", list: "yc", from: "2024", to: "2020" }, valid);
  assert.deepEqual(group, { sector: "sector:ai", list: "yc", from: 2020, to: 2024 });
  assert.deepEqual(readGroup(Object.fromEntries(groupParams(group)), valid), group);
  assert.ok(isAnyone(readGroup({ sector: "sector:x' OR 1=1", list: ["nope", "yc"], from: "20224", to: "-1" }, valid)));
  assert.deepEqual([yearsLabel({ from: 2022, to: null }), yearsLabel({ from: null, to: 2015 }), yearsLabel({ from: 2020, to: 2020 }), yearsLabel({ from: null, to: null })], ["founded since 2022", "founded up to 2015", "founded in 2020", null]);
  assert.deepEqual(many(["a", " a ", "", "b", "c"], 2), ["a", "b"]);
});

test("a CSV file quotes what it must and never holds a live formula", () => {
  assert.equal(csvCell('Acme, "Inc"'), '"Acme, ""Inc"""');
  assert.equal(csvCell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
  for (const start of ["+1", "-1", "@x", "\t=1", " =1"]) assert.ok(csvCell(start).replace(/^"/, "").startsWith("'"), start);
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvFile([["a", null, 2020], ["é", "b\nc", null]]), '\uFEFFa,,2020\r\né,"b\nc",\r\n');
});

test("evidence is strong when the company itself says so, or both sides do", () => {
  const of = (...kinds: Parameters<typeof strengthOf>[0][number]["kind"][]) => strengthOf(kinds.map((kind) => ({ kind })));
  assert.deepEqual([of("subprocessor"), of("company_post"), of("disclosed_vendor", "logo")], ["strong", "strong", "strong"]);
  // A story and a logo both come from the vendor.
  assert.deepEqual([of("case_study", "logo"), of("disclosed_vendor"), of("logo")], ["good", "good", "light"]);
  const now = new Date("2026-12-24T00:00:00Z");
  assert.deepEqual([isStale("2025-12-23T00:00:00Z", now), isStale("2025-12-25T00:00:00Z", now), monthLabel("2026-12-01T00:00:00Z")], [true, false, "Dec 2026"]);
});

test("a correction from outside is checked field by field", () => {
  const good = { kind: "company", entityId: -5, reason: "outdated", message: "  Moved to Clerk  ", sourceUrl: "" };
  assert.deepEqual(readCorrection(good), { kind: "company", entityId: -5, reason: "outdated", message: "Moved to Clerk", sourceUrl: null });
  const bad = [null, "x", { ...good, kind: "page" }, { ...good, entityId: "5" }, { ...good, entityId: 1.5 }, { ...good, entityId: 0 }, { ...good, reason: "toString" }, { ...good, message: "no" }, { ...good, message: "x".repeat(MESSAGE_MAX + 1) }, { ...good, sourceUrl: "javascript:alert(1)" }, { ...good, sourceUrl: "nope" }];
  for (const body of bad) assert.ok("error" in readCorrection(body), JSON.stringify(body)?.slice(0, 80));
});

test("one visitor can send ten corrections an hour", () => {
  assert.deepEqual(Array.from({ length: 11 }, () => allow("a", 0)).filter(Boolean).length, 10);
  assert.ok(allow("b", 0));
  assert.ok(allow("a", 3_600_000));
});

test("addresses are the same whichever tool comes first, and hold every choice", () => {
  const clerk = { id: 1, name: "Clerk", slug: "clerk" }, auth0 = { id: 2, name: "Auth0", slug: null };
  assert.equal(versusHref(inOrder([clerk, auth0])), versusHref(inOrder([auth0, clerk])));
  assert.equal(versusHref([clerk, auth0]), "/versus/clerk/auth0-2");
  assert.equal(findHref([clerk], [auth0], new URLSearchParams({ sector: "sector:ai" })), "/find?with=clerk&without=auth0-2&sector=sector%3Aai");
  assert.deepEqual(pageInfo("/versus/clerk/auth0"), { page_type: "versus", compare_count: 2 });
  assert.deepEqual(pageInfo("/my-stack", "?t=clerk"), { page_type: "my-stack" });
});
