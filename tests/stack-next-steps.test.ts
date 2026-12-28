import assert from "node:assert/strict";
import { test } from "node:test";

import { leadingTools } from "../lib/stack/next-steps";
import type { StackCategory } from "../lib/stack/providers";
import type { StackSlot } from "../lib/stack/tool-queries";

const slot = (category: StackCategory, ...tools: [number, string, number][]): StackSlot => ({ category, companies: 100, known: tools.length, tools: tools.map(([id, name, companies]) => ({ id, name, companies, category, slug: null, domain: null })) });

test("a thin company page suggests the leading tool for each job it does not cover, most used first", () => {
  const slots = [slot("foundational-llms", [1, "OpenAI", 40], [2, "Anthropic", 30]), slot("vector-databases", [3, "Pinecone", 60]), slot("app-db", [4, "Postgres", 90]), slot("ai-gateways")];
  const names = (own: { id: number; category: StackCategory | null }[], limit = 6) => leadingTools(slots, own, limit).map((tool) => tool.name);
  assert.deepEqual(names([]), ["Postgres", "Pinecone", "OpenAI"]);
  assert.deepEqual(names([{ id: 9, category: "app-db" }]), ["Pinecone", "OpenAI"]);
  // A tool it already uses is not suggested, even with no category on record.
  assert.deepEqual(names([{ id: 3, category: null }]), ["Postgres", "OpenAI"]);
  assert.deepEqual(names([], 1), ["Postgres"]);
});
