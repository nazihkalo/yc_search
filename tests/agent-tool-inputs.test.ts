import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { agentTools, clip } from "../lib/agent/tools";

const schemaOf = (tool: { inputSchema: unknown }) => tool.inputSchema as z.ZodType;

// The title the model wrote on the first production question. An 80-character schema limit
// rejected the whole show_companies call, so the block never rendered.
const LONG_TITLE =
  "New YC fintech and insurance companies at the intersection of finance and AI (Fall 2026–Winter 2027)";

test("display tools accept a title longer than the advised length", () => {
  const companies = [{ id: 42980, note: "AI-driven research and prediction for financial markets." }];
  assert.equal(schemaOf(agentTools.show_companies).safeParse({ title: LONG_TITLE, layout: "table", companies }).success, true);
  assert.equal(schemaOf(agentTools.show_founders).safeParse({ title: LONG_TITLE, founders: companies }).success, true);
  assert.equal(schemaOf(agentTools.chart_breakdown).safeParse({ title: LONG_TITLE, dimension: "year" }).success, true);
  assert.equal(schemaOf(agentTools.show_graph).safeParse({ title: LONG_TITLE }).success, true);
});

test("follow-ups accept long or extra suggestions", () => {
  const suggestions = Array.from({ length: 5 }, (_, index) => `${"Show only the early-stage ones that are hiring ".repeat(3)}${index}`);
  assert.equal(schemaOf(agentTools.suggest_followups).safeParse({ suggestions }).success, true);
});

test("clip shortens on a word boundary and leaves short text alone", () => {
  assert.equal(clip("  Robotics companies   in New York ", 90), "Robotics companies in New York");
  const clipped = clip(LONG_TITLE, 90);
  assert.ok(clipped.length <= 90);
  assert.ok(clipped.endsWith("…"));
  assert.ok(LONG_TITLE.startsWith(clipped.slice(0, -1)));
  assert.ok(!/[\s(]…$/.test(clipped));
});
