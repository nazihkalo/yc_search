import type { StackSlot, Tool } from "./tool-queries";

// Where a company page leads when it has few tools of its own to show.

/** A company with fewer known tools than this gets the extra sections. */
export const THIN_STACK = 5;

/** The most used tool for each job the company has no known tool for, the most common jobs first. */
export function leadingTools(slots: StackSlot[], own: Pick<Tool, "id" | "category">[], limit: number) {
  const ids = new Set(own.map((tool) => tool.id));
  const covered = new Set(own.map((tool) => tool.category));
  const seen = new Set<number>();
  return slots.filter((slot) => slot.tools.length && !covered.has(slot.category)).map((slot) => slot.tools[0])
    .filter((tool) => !ids.has(tool.id)).sort((a, b) => b.companies - a.companies || a.name.localeCompare(b.name))
    .filter((tool) => !seen.has(tool.id) && Boolean(seen.add(tool.id))).slice(0, limit);
}
