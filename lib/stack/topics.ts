import { STACK_CATEGORIES, type StackCategory } from "./providers";

// A topic is the blank in "What ___ does <company> use?". Every category is a
// topic, and a few broader topics gather several categories ("database",
// "AI tools"). The Record below is keyed by category, so adding a category
// without a topic fails to compile.

export type Topic = {
  /** URL segment: /company/<token>/<slug>. Never rename one that is live: it is an indexed address. */
  slug: string;
  /** Reads in "What <noun> does Cognition use?". */
  noun: string;
  categories: StackCategory[];
  /** A broad topic answered even when only one of its categories applies ("What database does X use?"). */
  always?: boolean;
};

const CATEGORY_TOPICS: Record<StackCategory, Omit<Topic, "categories">> = {
  "foundational-llms": { slug: "llm", noun: "LLM" },
  "model-serving-inference": { slug: "inference", noun: "model inference provider" },
  "ai-gateways": { slug: "ai-gateway", noun: "AI gateway" },
  neocloud: { slug: "gpu-cloud", noun: "GPU cloud" },
  "wholesale-gpu-capacity": { slug: "gpu-capacity", noun: "GPU capacity provider" },
  "vector-databases": { slug: "vector-database", noun: "vector database" },
  "data-labeling": { slug: "data-labeling", noun: "data labeling and AI training provider" },
  llmops: { slug: "llm-observability", noun: "LLM evals and observability tools" },
  "agent-tools": { slug: "agent-tools", noun: "agent tooling" },
  "search-research-ai": { slug: "search-api", noun: "search API" },
  "voice-ai-models-infrastructure": { slug: "voice-ai", noun: "voice AI" },
  "coding-agents": { slug: "coding-agent", noun: "coding agent" },
  "image-video-ai": { slug: "image-video-ai", noun: "image and video generation tools" },
  "ai-meeting-notetakers": { slug: "meeting-notetaker", noun: "AI meeting notetaker" },
  "ai-dictation": { slug: "dictation", noun: "AI dictation tool" },
  "data-warehouses": { slug: "data-warehouse", noun: "data warehouse" },
  "app-db": { slug: "application-database", noun: "application database" },
  pipelines: { slug: "data-pipeline", noun: "data pipeline and streaming tools" },
  "data-orchestration": { slug: "data-orchestration", noun: "data orchestration tool" },
  "business-intelligence": { slug: "business-intelligence", noun: "business intelligence tool" },
  cloud: { slug: "cloud", noun: "cloud provider" },
  "web-hosting-and-site-builders": { slug: "hosting", noun: "hosting provider" },
  devops: { slug: "devops", noun: "DevOps tools" },
  workflows: { slug: "workflow-engine", noun: "workflow engine" },
  integrations: { slug: "integrations", noun: "app integration and automation tools" },
  observability: { slug: "observability", noun: "observability tools" },
  "messaging-infrastructure": { slug: "messaging", noun: "messaging infrastructure" },
  "product-analytics-cdp-event-infrastructure": { slug: "product-analytics", noun: "product analytics tool" },
  "identity-providers": { slug: "identity-provider", noun: "identity provider" },
  payments: { slug: "payments", noun: "payment provider" },
  "ai-support-bots": { slug: "customer-support", noun: "customer support software" },
  "software-design": { slug: "design-tool", noun: "design tool" },
  "project-management": { slug: "project-management", noun: "project management tool" },
  communication: { slug: "communication", noun: "communication tools" },
  "content-creation": { slug: "content-creation", noun: "content creation tools" },
  "application-security": { slug: "application-security", noun: "application security tools" },
  "endpoint-security": { slug: "endpoint-security", noun: "endpoint security" },
  "password-managers": { slug: "password-manager", noun: "password manager" },
  compliance: { slug: "compliance", noun: "compliance software" },
  crm: { slug: "crm", noun: "CRM" },
  "sales-data-providers": { slug: "sales-data", noun: "sales data provider" },
  "sales-execution-and-orchestration": { slug: "sales-engagement", noun: "sales engagement tools" },
  "ai-first-gtm-agentic-systems": { slug: "ai-gtm", noun: "AI go-to-market tools" },
  "deal-sourcing": { slug: "deal-sourcing", noun: "deal sourcing tools" },
  "email-marketing": { slug: "email-marketing", noun: "email marketing tool" },
  "marketing-measurement": { slug: "marketing-measurement", noun: "marketing measurement tools" },
  seo: { slug: "seo", noun: "SEO tools" },
  aeo: { slug: "aeo", noun: "AEO tools" },
  "paid-ads": { slug: "ads", noun: "ad platforms" },
  fpa: { slug: "fpa", noun: "FP&A software" },
  "back-office": { slug: "payroll-hr", noun: "spend, payroll and HR software" },
  contracts: { slug: "contracts", noun: "contract and e-signature software" },
  training: { slug: "training", noun: "learning and training software" },
  ecommerce: { slug: "ecommerce", noun: "e-commerce tools" },
  construction: { slug: "construction-software", noun: "construction software" },
};

const inGroup = (group: string) => STACK_CATEGORIES.filter((category) => category.group === group).map((category) => category.id);

/** Broader questions people search for, answered from several categories. */
const BROAD_TOPICS: Topic[] = [
  { slug: "ai", noun: "AI tools", categories: inGroup("AI") },
  { slug: "database", noun: "database", categories: ["app-db", "vector-databases", "data-warehouses"], always: true },
  { slug: "data-stack", noun: "data tools", categories: inGroup("Data") },
  { slug: "infrastructure", noun: "infrastructure", categories: inGroup("Infrastructure") },
  { slug: "security", noun: "security tools", categories: inGroup("Security") },
  { slug: "sales-tools", noun: "sales tools", categories: inGroup("Sales") },
  { slug: "marketing-tools", noun: "marketing tools", categories: inGroup("Marketing") },
];

export const TOPICS: Topic[] = [
  ...BROAD_TOPICS,
  ...STACK_CATEGORIES.map((category) => ({ ...CATEGORY_TOPICS[category.id], categories: [category.id] as StackCategory[] })),
];

export const topicBySlug = (slug: string) => TOPICS.find((topic) => topic.slug === slug) ?? null;
export const topicForCategory = (category: StackCategory) => TOPICS.find((topic) => topic.categories.length === 1 && topic.categories[0] === category)!;

/**
 * Topics a company has an answer for, given the categories of its tools.
 * A broad topic is listed when it spans two or more of them, or one for an
 * `always` topic. A category topic that an `always` topic answers in full
 * is left out (its page names that topic as canonical), so no two listed
 * pages hold the same tools.
 */
export function topicsForCategories(categories: Iterable<string>) {
  const held = new Set(categories);
  const matched = (topic: Topic) => topic.categories.filter((category) => held.has(category));
  return TOPICS.filter((topic) => {
    const count = matched(topic).length;
    if (topic.categories.length > 1) return count >= (topic.always ? 1 : 2);
    return count === 1 && !coveringTopic(topic, held);
  });
}

/** The broad topic that shows exactly what this category topic would, if any. */
export function coveringTopic(topic: Topic, held: Set<string>) {
  if (topic.categories.length !== 1) return null;
  return TOPICS.find((broad) => broad.always && broad.categories.includes(topic.categories[0])
    && broad.categories.filter((category) => held.has(category)).length === 1) ?? null;
}
