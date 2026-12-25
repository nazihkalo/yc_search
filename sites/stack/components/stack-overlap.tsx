import Link from "next/link";

import type { OverlapCompany } from "../../../lib/stack/queries";
import { companyHref, companyToken, hostOf, vendorHref } from "../links";
import { Logo } from "./logo";

const NAMED = 3;

/**
 * The closest stacks, one row each: how much of this company's stack the other shares, drawn as a bar and written as counts,
 * the least common tools they share by name, and a link to the two side by side.
 */
export function StackOverlap({ company, tools, rows }: { company: { id: number; name: string }; tools: number; rows: OverlapCompany[] }) {
  return (
    <ol className="overlap">
      {rows.map((other) => (
        <li key={other.id}>
          <Link className="overlap-name" href={companyHref(other)}><Logo domain={hostOf(other.website)} /><span className="name">{other.name}</span></Link>
          <span className="overlap-share" title={`${other.name} has ${other.total} known tools; ${other.shared} of ${company.name}'s ${tools} are among them`}>
            <span className="overlap-bar" aria-hidden="true"><span style={{ width: `${(other.shared / tools) * 100}%` }} /></span>
            <span className="count"><strong>{other.shared}</strong> of {tools} shared</span>
          </span>
          <span className="overlap-tools">
            {other.tools.slice(0, NAMED).map((tool) => <Link key={tool.id} href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={16} />{tool.name}</Link>)}
            {other.tools.length > NAMED ? <span className="more">+{other.tools.length - NAMED}</span> : null}
          </span>
          <Link className="overlap-compare" href={`/compare?c=${companyToken(company)}&c=${companyToken(other)}`} aria-label={`Compare ${company.name} with ${other.name}`}>Compare</Link>
        </li>
      ))}
    </ol>
  );
}
