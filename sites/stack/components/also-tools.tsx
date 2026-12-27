import Link from "next/link";

import { categoryById, type VendorRow } from "../../../lib/stack/queries";
import { slotFor } from "../../../lib/stack/slots";
import { vendorHref } from "../links";
import { Logo } from "./logo";

/** Tools that do this job too but are mainly bought for another. Shown without counts, which would cover every use of the tool. */
export function AlsoTools({ tools, category }: { tools: VendorRow[]; category: { id: string; label: string } }) {
  if (!tools.length) return null;
  const main = (id: string) => slotFor(id)?.label ?? categoryById(id)?.label;
  return (
    <section className="block" id="also">
      <h2>Also do this</h2>
      <p className="lede">Mainly used for something else, and not ranked under {category.label}: the evidence shows who uses them, not for which job.</p>
      <ul className="also-tools">{tools.map((tool) => (
        <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span><strong className="name">{tool.name}</strong><small>Mainly {main(tool.category)}</small></span></Link></li>
      ))}</ul>
    </section>
  );
}
