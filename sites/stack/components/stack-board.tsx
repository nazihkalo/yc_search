import Link from "next/link";

import type { Group } from "../../../lib/stack/finder";
import { peerParams } from "../../../lib/stack/peers";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { slotFor } from "../../../lib/stack/slots";
import type { StackSlot } from "../../../lib/stack/tool-queries";
import { plural } from "../links";
import { JobIcon } from "./icons";
import { Logo } from "./logo";

/** Below this, a group's shares are too shaky to set against everyone's. */
const FEW = 20;
const LOGOS = 5;
export const jobHref = (category: string, group: Group) => `/shortlist?${new URLSearchParams([["category", category], ...peerParams(group)])}`;

/** Everything on record for a group at a glance: each category with its leading tools and how much stands behind it. */
export function StackBoard({ stack, group }: { stack: StackSlot[]; group: Group }) {
  const areas = [...new Set(STACK_CATEGORIES.map((category) => category.group))];
  return (
    <div className="board">
      {areas.map((area) => {
        const rows = STACK_CATEGORIES.filter((category) => category.group === area).flatMap((category) => { const found = stack.find((slot) => slot.category === category.id); return found ? [{ ...found, label: slotFor(category.id)?.label ?? category.label }] : []; });
        return rows.length ? (
          <section key={area}>
            <h2>{area} <span>{plural(rows.reduce((sum, row) => sum + row.known, 0), "tool")}</span></h2>
            <ul>{rows.map((row) => (
              <li key={row.category}>
                <Link href={jobHref(row.category, group)}>
                  <JobIcon category={row.category} size={20} />
                  <span className="what"><strong>{row.label}</strong><small>{plural(row.known, "tool")} · {plural(row.companies, "company", "companies")}</small></span>
                  <span className="logos">{row.tools.slice(0, LOGOS).map((tool) => <span key={tool.id} title={`${tool.name}: ${plural(tool.companies, "company", "companies")}`}><Logo domain={tool.domain} tool={tool.name} size={24} /><span className="sr">{tool.name} </span></span>)}</span>
                </Link>
              </li>
            ))}</ul>
          </section>
        ) : null;
      })}
    </div>
  );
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
