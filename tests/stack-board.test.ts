import assert from "node:assert/strict";
import { test } from "node:test";

import { ANYONE, peerParams, PEERS, peersById, peersOf } from "../lib/stack/peers";
import { STACK_CATEGORIES } from "../lib/stack/providers";
import { PICK_SLOTS } from "../lib/stack/slots";
import type { StackSlot, ToolComparison } from "../lib/stack/tool-queries";
import { verdicts } from "../lib/stack/verdict";
import { setsApart } from "../sites/stack/components/stack-board";
import { groupOf } from "../sites/stack/request";

test("every job is a real category, listed once", () => {
  const known = new Set<string>(STACK_CATEGORIES.map((category) => category.id));
  assert.deepEqual(PICK_SLOTS.filter((slot) => !known.has(slot.category)), []);
  assert.equal(new Set(PICK_SLOTS.map((slot) => slot.category)).size, PICK_SLOTS.length);
});

test("a group of peers survives its own address", () => {
  for (const peers of PEERS) assert.equal(peersOf(groupOf(Object.fromEntries(peerParams(peers.group)))), peers, peers.id);
});

test("older addresses still name the same group, and unknown ones mean everyone", () => {
  assert.equal(peersOf(groupOf({ sector: "sector:ai" })), peersById("ai"));
  assert.deepEqual(groupOf({ peers: "nobody", sector: "sector:nothing" }), ANYONE);
  const odd = { ...ANYONE, sector: "sector:legal", from: 2020 };
  assert.deepEqual(groupOf(Object.fromEntries(peerParams(odd))), odd);
});

const slot = (companies: number, ...counts: number[]): StackSlot => ({ category: "crm", companies, known: counts.length, tools: counts.map((count, id) => ({ id, name: `T${id}`, slug: null, domain: `t${id}.com`, category: "crm", companies: count })) });
test("what sets a group apart needs both a wide gap and enough companies", () => {
  const everyone = [slot(1000, 500, 100, 20)];
  assert.deepEqual(setsApart([slot(100, 50, 30, 7)], everyone).map((tool) => [tool.id, tool.lift.toFixed(1)]), [[1, "3.0"]]);
  assert.deepEqual(setsApart([slot(19, 1, 18)], everyone), []);
  const nameless = slot(100, 50, 30);
  nameless.tools[1].domain = null;
  assert.deepEqual(setsApart([nameless], everyone), []);
});

type Profile = ToolComparison["profiles"][number];
const profile = (id: number, companies: number, more: Partial<Profile> = {}) => ({ id, companies, dated: 0, young: 0, sectors: [], ...more }) as unknown as Profile;
const names = new Map([[1, "One"], [2, "Two"]]);
const say = (a: Profile, b: Profile, both = 0) => verdicts({ profiles: [a, b], pairs: [{ a: 1, b: 2, companies: both }], youngFrom: 2022 } as unknown as ToolComparison, names);
test("a verdict names the larger tool whichever side it is on, and calls a near tie a tie", () => {
  assert.deepEqual(say(profile(1, 20), profile(2, 60)), [{ kind: "reach", tool: 2, text: "Two has 3 times the companies on record." }]);
  assert.equal(say(profile(1, 60), profile(2, 40))[0].text, "One has 50% more companies on record.");
  assert.equal(say(profile(1, 50), profile(2, 48))[0].tool, null);
});
test("a verdict stays quiet about age and sector when too few companies stand behind it", () => {
  const ai = [{ id: "ai", label: "AI", companies: 30 }];
  const loud = say(profile(1, 50, { dated: 40, young: 30, sectors: ai }), profile(2, 50, { dated: 40, young: 10 }), 4);
  assert.deepEqual(loud.map((line) => [line.kind, line.tool]), [["reach", null], ["age", 1], ["sector", 1], ["both", null]]);
  assert.deepEqual(say(profile(1, 9, { dated: 9, young: 9, sectors: ai }), profile(2, 9, { dated: 9 })), []);
});
