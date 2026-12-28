import assert from "node:assert/strict";
import { test } from "node:test";

import { companyFaq, evidenceSentence, joinNames, ordinal, reachSentence, stackSummary, topicAnswer, topicQuestion, type ArticleTool } from "../lib/stack/article";
import { STACK_CATEGORIES } from "../lib/stack/providers";
import { TOPICS, coveringTopic, topicBySlug, topicsForCategories } from "../lib/stack/topics";

const seen = "2026-11-03T00:00:00.000Z";
const tool = (id: number, name: string, category: string, kinds: ArticleTool["evidence"][number]["kind"][]): ArticleTool => ({
  id, name, category, evidence: kinds.map((kind, i) => ({ kind, url: `https://example.com/${id}/${i}`, text: null, confidence: 0.9, seenAt: seen })),
});

test("every category has exactly one topic, and topic slugs are unique", () => {
  const slugs = TOPICS.map((topic) => topic.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const category of STACK_CATEGORIES) {
    assert.equal(TOPICS.filter((topic) => topic.categories.length === 1 && topic.categories[0] === category.id).length, 1, category.id);
  }
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test("a broad topic is listed only when it adds a page that no category page already shows", () => {
  const slugs = (categories: string[]) => topicsForCategories(categories).map((topic) => topic.slug);
  // One AI category: "AI tools" would repeat the LLM page.
  assert.deepEqual(slugs(["foundational-llms"]), ["llm"]);
  // Two AI categories: the broad page gathers both.
  assert.ok(slugs(["foundational-llms", "vector-databases"]).includes("ai"));
  // "database" is always answered, and replaces the one category page it would duplicate.
  assert.deepEqual(slugs(["app-db"]), ["database"]);
  assert.equal(coveringTopic(topicBySlug("application-database")!, new Set(["app-db"]))?.slug, "database");
  const both = slugs(["app-db", "data-warehouses"]);
  assert.ok(both.includes("database") && both.includes("application-database") && both.includes("data-warehouse"));
  assert.equal(coveringTopic(topicBySlug("application-database")!, new Set(["app-db", "data-warehouses"])), null);
  assert.deepEqual(slugs([]), []);
});

test("sentences are built from the evidence kinds present, strongest first", () => {
  assert.equal(evidenceSentence("Acme", tool(1, "Stripe", "payments", ["logo", "subprocessor"])),
    "Acme lists Stripe as a subprocessor, and Stripe shows Acme on its customer page.");
  assert.equal(evidenceSentence("Acme", tool(1, "Stripe", "payments", ["disclosed_vendor", "subprocessor"])),
    "Acme lists Stripe as a subprocessor, and it names Stripe on its privacy or security pages.");
  assert.equal(evidenceSentence("Acme", tool(1, "Stripe", "payments", [])), "");
});

test("answers and reach read correctly at the edges", () => {
  assert.equal(joinNames(["A"]), "A");
  assert.equal(joinNames(["A", "B", "C"]), "A, B and C");
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 112].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "112th"]);
  assert.equal(topicQuestion({ noun: "database" }, "Cognition"), "What database does Cognition use?");
  const tools = [tool(1, "Postgres", "app-db", ["subprocessor"]), tool(2, "Pinecone", "vector-databases", ["case_study", "logo"])];
  assert.equal(topicAnswer("Cognition", { noun: "database" }, tools), "Cognition uses Postgres and Pinecone for its database, according to 3 public sources.");
  assert.equal(reachSentence("Pinecone", { companies: 40, rank: 1, of: 7 }, 1864, "Vector Databases"),
    "Pinecone is used by 40 of the 1,864 companies tracked here, more than any other tool in Vector Databases.");
  assert.equal(reachSentence("Qdrant", { companies: 9, rank: 3, of: 7 }, 1864, "Vector Databases"),
    "Qdrant is used by 9 of the 1,864 companies tracked here, 3rd of 7 tools in Vector Databases.");
  assert.equal(reachSentence("Qdrant", undefined, 1864, null), "");
});

test("the company summary and FAQ name the largest areas and every listed topic", () => {
  assert.equal(stackSummary("Acme", [], []), "No public source names a tool Acme uses yet.");
  assert.equal(stackSummary("Acme", ["OpenAI", "Anthropic", "Pinecone", "Modal", "Vanta"], [{ label: "AI", tools: ["OpenAI", "Anthropic", "Pinecone", "Modal"] }, { label: "Security", tools: ["Vanta"] }]),
    "Acme uses 5 tools with public evidence. The most documented areas are AI (OpenAI, Anthropic, Pinecone and 1 more) and Security (Vanta).");
  const faq = companyFaq("Acme", 2, [{ topic: { noun: "LLM" }, tools: [tool(1, "OpenAI", "foundational-llms", ["logo"])] }]);
  assert.deepEqual(faq.map((item) => item.question), ["What tech stack does Acme use?", "What LLM does Acme use?"]);
});

test("a company whose tools have no category has them named, never an empty area", () => {
  assert.equal(stackSummary("Pango", ["moburst"], []), "Pango uses 1 tool with public evidence: moburst.");
  assert.equal(stackSummary("fomo", ["Crossmint", "Pimlico"], [{ label: "AI", tools: [] }]), "fomo uses 2 tools with public evidence: Crossmint and Pimlico.");
  assert.equal(stackSummary("Acme", ["A", "B", "C", "D", "E", "F", "G"], []), "Acme uses 7 tools with public evidence: A, B, C, D, E and 2 more.");
  assert.match(companyFaq("Pango", 1, [])[0].answer, /^Pango uses 1 tool with public evidence, linked to/);
});
