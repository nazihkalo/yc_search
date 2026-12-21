import type { Metadata } from "next";
import Link from "next/link";

import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { validCohort, type VendorRow } from "../../../lib/stack/queries";
import { getCohorts, getMostDocumented, getVendors } from "../cached";
import { Cohorts } from "../components/cohorts";
import { JsonLd, siteData } from "../components/json-ld";
import { Logo } from "../components/logo";
import { groupAnchor, Rail } from "../components/rail";
import { BRAND, SITE_URL } from "../brand";
import { companyHref, hostOf, plural, vendorHref, withCohort } from "../links";

export const dynamic = "force-dynamic";
// Cohort views are filters of this page, not pages of their own.
export const metadata: Metadata = { alternates: { canonical: "/" } };
const SHOWN = 5;

export default async function Home({ searchParams }: { searchParams: Promise<{ cohort?: string }> }) {
  const cohort = validCohort((await searchParams).cohort);
  const [cohorts, vendors, documented] = await Promise.all([getCohorts(), getVendors(cohort), getMostDocumented(cohort, 12)]);
  const byCategory = new Map<string, VendorRow[]>();
  for (const vendor of vendors) byCategory.set(vendor.category, [...(byCategory.get(vendor.category) ?? []), vendor]);
  const groups = [...new Set(STACK_CATEGORIES.map((category) => category.group))];
  const selected = cohorts.find((item) => item.id === cohort);
  const total = selected?.companies ?? 0;
  const heading = selected?.kind === "sector" ? `What ${selected.label} companies use` : selected?.kind === "tool" ? `What ${selected.label} use` : BRAND.tagline;

  return (
    <>
      <JsonLd data={siteData({ name: BRAND.name, url: SITE_URL, description: BRAND.description })} />
      <section className="intro">
        <h1>{heading}</h1>
        <p>{plural(total, "company", "companies")} and {plural(vendors.length, "tool")}. Sources are subprocessor lists, customer stories and vendors’ customer pages.</p>
      </section>
      <Cohorts cohorts={cohorts} current={cohort} path="/" />
      <nav className="jump" aria-label="Category groups">
        {groups.filter((group) => STACK_CATEGORIES.some((category) => category.group === group && byCategory.has(category.id))).map((group) => <a key={group} href={`#${groupAnchor(group)}`}>{group}</a>)}
      </nav>
      <div className="browse">
      <Rail counts={new Map([...byCategory].map(([id, rows]) => [id, rows.length]))} cohort={cohort} />
      <div>
      {groups.map((group) => {
        const categories = STACK_CATEGORIES.filter((category) => category.group === group && byCategory.has(category.id));
        return categories.length ? (
          <section key={group} className="group" id={groupAnchor(group)}>
            <h2>{group}</h2>
            <div className="sheet">
              {categories.map((category) => {
                const rows = byCategory.get(category.id)!;
                return (
                  <div key={category.id} className="part">
                    <h3><Link href={withCohort(`/category/${category.id}`, cohort)}>{category.label}</Link></h3>
                    <ol>
                      {rows.slice(0, SHOWN).map((vendor) => (
                        <li key={vendor.id}>
                          <Link href={vendorHref(vendor)}>
                            <span className="bar" style={{ width: `${(vendor.companies / rows[0].companies) * 100}%` }} aria-hidden="true" />
                            <Logo domain={vendor.domain} /><span className="name">{vendor.name}</span>
                            <span className="count">{vendor.companies.toLocaleString("en-US")}</span>
                          </Link>
                        </li>
                      ))}
                    </ol>
                    {rows.length > SHOWN ? <Link className="more" href={withCohort(`/category/${category.id}`, cohort)}>All {rows.length}</Link> : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      })}
      {documented.length ? (
        <section className="group">
          <h2>Most documented stacks</h2>
          <ul className="companies">
            {documented.map((company) => (
              <li key={company.id}><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} size={24} /><span className="name">{company.name}</span><span className="count">{plural(company.vendors, "tool")}</span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
      </div>
      </div>
    </>
  );
}
