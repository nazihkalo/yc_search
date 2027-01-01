import assert from "node:assert/strict";
import { test } from "node:test";
import { type CompanyVendorRow, buildCompanyTools, isToolName, readSnippet, toolName } from "../lib/company-tools";
import { TOOL_CATEGORIES, categoryInfo } from "../lib/vendor-categories";

const row = (over: Partial<CompanyVendorRow>): CompanyVendorRow => ({
  id: 1, name: "OpenAI", spellings: [], domain: "openai.com", category: "foundational-llms", relationshipType: "subprocessor",
  evidenceUrl: "https://acme.com/subprocessors", evidenceSnippet: null, lastCheckedAt: null, ...over,
});

test("a table row gives the purpose and the place", () => {
  const snippet = "s States | [View Policy](https://x.com/privacy) | | Intercom | Customer support | USA | [View Policy](https://intercom.com) | | [OpenAI](https://openai.com) | AI support | United States | [View Policy](https://openai.com/p) | | PostHog | Analytics and ev";
  assert.deepEqual(readSnippet(snippet, ["OpenAI"]), { purpose: "AI support", location: "United States", website: "openai.com", quote: null });
  // The last row is cut, so its half-finished cell is not used.
  assert.equal(readSnippet(snippet, ["PostHog"]).purpose, null);
});

test("a cookie table does not describe the tool", () => {
  assert.equal(readSnippet("| Cookie Name | Provider | Duration | | --- | --- | --- | | __hssc | Hubspot | 31 Mins | | _ga | Google", ["HubSpot", "Hubspot"]).purpose, null);
});

test("rows that ran together end at a place or at another tool", () => {
  const flat = "Subprocessors Anthropic AI model provider United States Auth0 Identity & authentication United States AWS Cloud infrastructure hosting United States";
  assert.deepEqual(readSnippet(flat, ["Auth0"], ["Anthropic", "AWS"]), { purpose: "Identity & authentication", location: "United States", website: null, quote: null });
  const bullets = "Anthropic • AI services Daytona Exa Sentry • Cloud monitoring Rootly • Incident management 1-10 of 10";
  assert.equal(readSnippet(bullets, ["Sentry"], ["Rootly", "Exa"]).purpose, "Cloud monitoring");
  assert.equal(readSnippet(bullets, ["Rootly"], ["Sentry"]).purpose, null);
});

test("a list label describes the tools after it", () => {
  assert.equal(readSnippet("Platform. * _AI Processing & PDF Parsing:_ OpenAI, Anthropic (Claude), and Reducto. * _HR:_ Rippling.", ["Anthropic"]).purpose, "AI Processing & PDF Parsing");
});

test("prose is quoted only as a whole sentence about use", () => {
  const snippet = "rols are being measured. PCI compliance efforts are ongoing here. Credit card payments are processed by Stripe, a PCI Level 1 service provider. This is the most stri";
  assert.equal(readSnippet(snippet, ["Stripe"]).quote, "Credit card payments are processed by Stripe, a PCI Level 1 service provider.");
  assert.deepEqual(readSnippet("Communication. Redesigned. Slack and Teams gave you messaging. We built", ["Slack"]), { purpose: null, location: null, website: null, quote: null });
  assert.equal(readSnippet("ch as Stripe to process payments and", ["Stripe"]).quote, null);
});

test("names read as people say them", () => {
  assert.equal(toolName("Sentry (Functional Software, Inc.)"), "Sentry");
  assert.equal(toolName("Auth0 (an Okta company)"), "Auth0");
  assert.equal(toolName("SpaceXAI LLC (d/b/a xAI)"), "xAI");
  assert.equal(toolName("Mendable, Inc. (Firecrawl)"), "Mendable (Firecrawl)");
});

test("headings and run-on cells are not tools", () => {
  for (const name of ["Web beacons**", "To enforce our [Terms of Service]", "Telephone: [+82-2-6252-2080]", "ChronosphereServices and support"]) assert(!isToolName(name, null), name);
  for (const name of ["Rootly", "Institute of Software Development and Training, LLC", "Churn Buster"]) assert(isToolName(name, null), name);
});

test("rows about one tool become one entry with every source once", () => {
  const tools = buildCompanyTools([
    row({ relationshipType: "disclosed_vendor", evidenceUrl: "https://acme.com/privacy", lastCheckedAt: "2026-12-01T00:00:00.000Z" }),
    row({ evidenceSnippet: "| OpenAI | AI support | USA |", lastCheckedAt: "2026-12-02T00:00:00.000Z" }),
    row({ evidenceUrl: "https://acme.com/subprocessors/#list" }),
    row({ id: 2, name: "**Cookies**", domain: null, category: null }),
  ]);
  assert.equal(tools.length, 1);
  assert.equal(tools[0].relationship, "subprocessor");
  assert.equal(tools[0].purpose, "AI support");
  assert.equal(tools[0].location, "United States");
  assert.equal(tools[0].lastCheckedAt, "2026-12-02T00:00:00.000Z");
  assert.deepEqual(tools[0].sources.map((source) => source.label), ["Subprocessor list", "Privacy policy"]);
});

test("every older /stack address still names a category, and none is used twice", () => {
  const slugs = TOOL_CATEGORIES.map((category) => category.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of ["cloud", "ai-models", "payments", "analytics", "infrastructure", "productivity", "observability", "security", "authentication", "crm", "email", "customer-support", "data-warehouses", "legal", "hr", "other"]) assert(slugs.includes(slug), slug);
  assert.equal(categoryInfo(null).key, "other");
});
