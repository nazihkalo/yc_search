import { STACK_CATEGORIES } from "./stack/providers";

// The tool categories of What Companies Use (vendors.stack_category), shared by company
// pages and the public /stack pages. Both sites read one database, so a tool sits in the same place on each.

export type ToolCategory = {
  /** The stored category id, or "other". */
  key: string;
  slug: string;
  label: string;
  /** The area the category belongs to: "AI", "Data", "Infrastructure"… */
  group: string;
};

// Addresses the pages had under the sixteen older categories. Each stays with the category that took over its tools.
const SLUGS: Record<string, string> = {
  "foundational-llms": "ai-models",
  "product-analytics-cdp-event-infrastructure": "analytics",
  "web-hosting-and-site-builders": "infrastructure",
  "project-management": "productivity",
  compliance: "security",
  "identity-providers": "authentication",
  "messaging-infrastructure": "email",
  "ai-support-bots": "customer-support",
  contracts: "legal",
  "back-office": "hr",
};
const LABELS: Record<string, string> = { "product-analytics-cdp-event-infrastructure": "Product Analytics" };

export const OTHER: ToolCategory = { key: "other", slug: "other", label: "Other tools", group: "Other" };
export const TOOL_CATEGORIES: ToolCategory[] = [
  ...STACK_CATEGORIES.map(({ id, label, group }) => ({ key: id, slug: SLUGS[id] ?? id, label: LABELS[id] ?? label, group })),
  OTHER,
];
export const CATEGORY_GROUPS = [...new Set(TOOL_CATEGORIES.map((category) => category.group))];
const BY_KEY = new Map(TOOL_CATEGORIES.map((category, rank) => [category.key, { category, rank }]));

export const categoryInfo = (key: string | null) => BY_KEY.get(key ?? "other")?.category ?? OTHER;
export const categoryRank = (key: string) => BY_KEY.get(key)?.rank ?? TOOL_CATEGORIES.length;
