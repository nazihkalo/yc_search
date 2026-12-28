import type { Group } from "../../../lib/stack/finder";
import { peerParams } from "../../../lib/stack/peers";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { slotFor } from "../../../lib/stack/slots";
import type { StackSlot } from "../../../lib/stack/tool-queries";
import { plural } from "../links";
import { CategoryBoard } from "./category-board";

/** Below this, a group's shares are too shaky to set against everyone's. */
const FEW = 20;
/** Leaders spelled out in each row, since a logo alone is not always known. */
const NAMED = 3;
export const jobHref = (category: string, group: Group) => `/shortlist?${new URLSearchParams([["category", category], ...peerParams(group)])}`;

/** Everything on record for a group at a glance: each category with its leading tools by name. */
export function StackBoard({ stack, group }: { stack: StackSlot[]; group: Group }) {
  const areas = [...new Set(STACK_CATEGORIES.map((category) => category.group))].map((area) => {
    const rows = STACK_CATEGORIES.filter((category) => category.group === area).flatMap((category) => {
      const found = stack.find((slot) => slot.category === category.id);
      return found ? [{ category: category.id, href: jobHref(category.id, group), label: slotFor(category.id)?.label ?? category.label, count: found.known, line: found.tools.slice(0, NAMED).map((tool) => tool.name).join(", "), tools: found.tools }] : [];
    });
    return { area, note: plural(rows.reduce((sum, row) => sum + row.count, 0), "tool"), rows };
  });
  return <CategoryBoard areas={areas} />;
}

/** Tools the group uses far more often than companies in general, most distinctive first. */
export function setsApart(stack: StackSlot[], everyone: StackSlot[], { least = 8, times = 1.4, count = 5 } = {}) {
  return stack.flatMap((slot) => {
    const all = everyone.find((item) => item.category === slot.category);
    return slot.companies < FEW ? [] : slot.tools.flatMap((tool) => {
      const usual = all?.tools.find((item) => item.id === tool.id);
      const lift = usual ? (tool.companies / slot.companies) / (usual.companies / all!.companies) : 0;
      // A vendor with no website is sometimes a phrase misread as a name: not one to feature.
      return tool.domain && tool.companies >= least && lift >= times ? [{ ...tool, lift }] : [];
    });
  }).sort((a, b) => b.lift - a.lift).slice(0, count);
}
