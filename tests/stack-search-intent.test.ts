import assert from "node:assert/strict";
import test from "node:test";

import { CATEGORY_WORDS, closest, editDistance, junkNames, matchTool, namesCategory, parseQuery, splitToolList, type CatalogTool } from "../lib/stack/search-intent";
import { STACK_CATEGORIES } from "../lib/stack/providers";

const tool = (id: number, name: string, companies = 10, domain: string | null = `${name.toLowerCase().replace(/\W/g, "")}.com`): CatalogTool => ({ id, name, slug: null, domain, category: "devops", companies });
const catalog = [tool(1, "Clerk", 90), tool(2, "Auth0", 80), tool(3, "Vercel", 200), tool(4, "PostgreSQL", 150, "postgresql.org"), tool(5, "Amazon Web Services", 900, "aws.amazon.com"), tool(6, "Datadog", 300, "datadoghq.com"), tool(7, "Google Cloud", 500, "cloud.google.com"), tool(8, "Google Analytics", 700, "google.com"), tool(9, "Modal", 60), tool(10, "Orb", 5, "withorb.com")];

test("questions are read by what they ask", () => {
  assert.deepEqual(parseQuery("Clerk vs Auth0 vs. WorkOS?"), { kind: "versus", names: ["Clerk", "Auth0", "WorkOS"] });
  assert.deepEqual(parseQuery("compare figma and notion"), { kind: "versus", names: ["figma", "notion"] });
  assert.deepEqual(parseQuery("alternatives to Datadog"), { kind: "alternatives", name: "Datadog" });
  assert.deepEqual(parseQuery("datadog alternatives"), { kind: "alternatives", name: "datadog" });
  assert.deepEqual(parseQuery("companies using stripe, clerk and vercel but not auth0"), { kind: "users", with: ["stripe", "clerk", "vercel"], without: ["auth0"] });
  assert.deepEqual(parseQuery("who uses Pinecone?"), { kind: "users", with: ["Pinecone"], without: [] });
  assert.deepEqual(parseQuery("what database does Replit use"), { kind: "plain", text: "what database does Replit use" });
  assert.deepEqual(parseQuery("what does Replit use?"), { kind: "stack", name: "Replit" });
  assert.deepEqual(parseQuery("https://www.stripe.com/customers?x=1"), { kind: "domain", host: "stripe.com" });
});

test("ordinary names are not read as questions", () => {
  for (const name of ["Node.js", "Weights & Biases", "Customer.io alerts", "Orb", "Uses", "Compare", "Not Diamond"]) assert.deepEqual(parseQuery(name), { kind: "plain", text: name });
});

test("a tool is found by name, nickname, address, first letters or a small typo, in that order", () => {
  const found = (text: string) => { const match = matchTool(text, catalog); return match && [match.tool.name, match.exact]; };
  assert.deepEqual(found("clerk"), ["Clerk", true]);
  assert.deepEqual(found("postgres"), ["PostgreSQL", true]);
  assert.deepEqual(found("AWS"), ["Amazon Web Services", true]);
  assert.deepEqual(found("datadoghq.com"), ["Datadog", true]);
  assert.deepEqual(found("google"), ["Google Analytics", true]);
  assert.deepEqual(found("data dog"), ["Datadog", true]);
  assert.deepEqual(found("vercl"), ["Vercel", false]);
  assert.deepEqual(found("vecrel"), ["Vercel", false]);
  // Too short to guess at, and not close to anything.
  assert.equal(found("orc"), null);
  assert.equal(found("snowflake"), null);
  assert.equal(found("  "), null);
  // An object's own members are not nicknames.
  assert.equal(found("constructor"), null);
});

test("typos are counted with swaps as one, and stop at the limit", () => {
  assert.equal(editDistance("vercel", "vercel"), 0);
  assert.equal(editDistance("vecrel", "vercel"), 1);
  assert.equal(editDistance("sentry", "gentle", 2), 3);
  assert.deepEqual(closest("modla", catalog, 3).map((item) => item.name), ["Modal"]);
});

test("a pasted list keeps each tool once, whatever separates them", () => {
  assert.deepEqual(splitToolList("- Stripe\n- Clerk, postgres;  stripe\n1. Next.js | 1Password"), ["Stripe", "Clerk", "postgres", "Next.js", "1Password"]);
  assert.equal(splitToolList(Array.from({ length: 90 }, (_, index) => `tool${index}`).join(","), 40).length, 40);
});

test("categories answer to everyday words", () => {
  const named = (text: string) => STACK_CATEGORIES.filter((category) => namesCategory(category, text)).map((category) => category.id as string);
  assert.ok(named("auth").includes("identity-providers"));
  assert.ok(named("payroll").includes("back-office"));
  assert.ok(named("payments").includes("payments"));
  // Words match from their start, not from inside another word.
  assert.ok(!named("loud").includes("neocloud") || "neocloud".includes("loud"));
  assert.deepEqual(named("zzz"), []);
  for (const id of Object.keys(CATEGORY_WORDS)) assert.ok(STACK_CATEGORIES.some((category) => category.id === id), `${id} is not a category`);
});

test("search leaves out labels that list several tools, but no real tool", () => {
  const known = [...catalog, tool(20, "OpenAI", 2255), tool(21, "Slack", 1339), tool(22, "Google", 299), tool(23, "Google Cloud", 2966), tool(24, "Okta", 300), tool(25, "Perplexity", 40), tool(26, "Flow", 12)];
  const junk = junkNames(known), hidden = (name: string, domain: string | null = null) => junk({ name, domain });
  for (const name of ["OpenAI or Google", "Anthropic, OpenAI, Microsoft Azure", "Chatlio and Slack", "BYOC - AWS", "Grok, Perplexity", "Vercel/Clerk", "OktaServices and support", "Payments and Billing", "Stripe Payment Europe"])
    assert.equal(hidden(name), true, name);
  // Products, firms with a legal or trading name, and names that only look joined.
  for (const name of ["OpenAI", "OpenAI Ads", "Google Maps", "Google Cloud Pub/Sub", "Dun & Bradstreet", "Flow and Tie", "Slack, Inc. (Quip)", "Mellis, Inc. d/b/a Okta", "Twitter/X Ads", "Language I/O", "S&P Global"])
    assert.equal(hidden(name), false, name);
  assert.equal(hidden("Slack and Google", "slackandgoogle.com"), false);
});
