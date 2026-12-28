import Link from "next/link";

import { leadingTools } from "../../../lib/stack/next-steps";
import { ANYONE } from "../../../lib/stack/peers";
import type { StackCategory } from "../../../lib/stack/providers";
import { categoryById } from "../../../lib/stack/queries";
import { getSharedTools } from "../../../lib/stack/tool-queries";
import { getMostDocumented, getUsualStack } from "../cached";
import { companyHref, hostOf, plural, vendorHref, withCohort } from "../links";
import { Logo } from "./logo";

const LISTED = 6;
type Company = { id: number; stack: { id: number; category: StackCategory | null }[]; sectors: { id: string; label: string }[] };

/** Where to go from a company with few known tools: who else uses them, what its sector uses, and the sector's fullest stacks. */
export async function NextSteps({ company, withShared }: { company: Company; withShared: boolean }) {
  // What the company does, not the kind of tool it sells: "Vector Databases vendors" is too small a group to call usual.
  const sector = company.sectors.find((item) => !item.id.startsWith("tool:"));
  const cohort = sector ? `sector:${sector.id}` : "all";
  const [shared, slots, documented] = await Promise.all([
    withShared && company.stack.length ? getSharedTools(company.id) : [],
    getUsualStack({ ...ANYONE, sector: sector ? cohort : "" }),
    getMostDocumented(cohort, LISTED + 1),
  ]);
  const tools = leadingTools(slots, company.stack, LISTED);
  const companies = documented.filter((other) => other.id !== company.id).slice(0, LISTED);
  const who = sector ? `${sector.label} companies` : "other companies";
  return (
    <>
      {shared.length ? (
        <section className="block next-steps">
          <h2>Who else uses {shared.length === 1 ? shared[0].name : "these tools"}</h2>
          <ol className="overlap reuse">
            {shared.map((tool) => (
              <li key={tool.id}>
                <Link className="overlap-name" href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} /><span className="name">{tool.name}</span></Link>
                <span className="overlap-tools">{tool.examples.map((other) => <Link key={other.id} href={companyHref(other)}><Logo domain={hostOf(other.website)} size={16} />{other.name}</Link>)}</span>
                {tool.others > tool.examples.length ? <Link className="overlap-compare" href={vendorHref(tool)} aria-label={`All companies that use ${tool.name}`}>All {(tool.others + 1).toLocaleString("en-US")}</Link> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {tools.length ? (
        <section className="block next-steps">
          <div className="block-head"><h2>What {who} use</h2><Link className="more" href={withCohort("/", cohort)}>See every category</Link></div>
          <p className="lede">The most used tool for each job{company.stack.length ? " not covered above" : ""}, by companies with public evidence.</p>
          <ul className="companies leading-tools">{tools.map((tool) => (
            <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} /><span className="name">{tool.name}</span><span className="count">{tool.category ? categoryById(tool.category)?.label : null}</span></Link></li>
          ))}</ul>
        </section>
      ) : null}
      {companies.length ? (
        <section className="block next-steps">
          <h2>{sector ? `${sector.label} companies` : "Companies"} with the most known tools</h2>
          <ul className="companies">{companies.map((other) => (
            <li key={other.id}><Link href={companyHref(other)}><Logo domain={hostOf(other.website)} /><span className="name">{other.name}</span><span className="count">{plural(other.vendors, "tool")}</span></Link></li>
          ))}</ul>
        </section>
      ) : null}
    </>
  );
}
