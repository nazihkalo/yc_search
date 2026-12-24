import type { StackCategory } from "./providers";

// A stack is a set of jobs, each filled by a tool. These are the jobs most companies have, in the words people use for them.
// The full list of categories is wider; it stays on the category pages.

export type Slot = { category: StackCategory; label: string };
export const SLOTS: Slot[] = [
  { category: "cloud", label: "Cloud" },
  { category: "web-hosting-and-site-builders", label: "Hosting" },
  { category: "app-db", label: "Database" },
  { category: "identity-providers", label: "Sign-in" },
  { category: "payments", label: "Payments" },
  { category: "foundational-llms", label: "AI models" },
  { category: "coding-agents", label: "AI coding" },
  { category: "llmops", label: "AI testing" },
  { category: "vector-databases", label: "Vector search" },
  { category: "agent-tools", label: "Agent tools" },
  { category: "devops", label: "Code & CI" },
  { category: "observability", label: "Monitoring" },
  { category: "product-analytics-cdp-event-infrastructure", label: "Analytics" },
  { category: "data-warehouses", label: "Data warehouse" },
  { category: "messaging-infrastructure", label: "Email & SMS" },
  { category: "ai-support-bots", label: "Support" },
  { category: "crm", label: "CRM" },
  { category: "project-management", label: "Docs & planning" },
  { category: "compliance", label: "Compliance" },
  { category: "back-office", label: "Payroll & spend" },
];
/** Also offered when picking tools by logo. Too one-sided to make a matchup. */
export const PICK_SLOTS: Slot[] = [...SLOTS,
  { category: "communication", label: "Team chat" },
  { category: "software-design", label: "Design" },
];
export const slotFor = (category: string | null) => PICK_SLOTS.find((slot) => slot.category === category) ?? null;
