import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { categoryById, getCategoryCounts, getCohorts, getFoundingYears, getVendorExamples, getVendors, validCohort } from "../../../../../lib/stack/queries";
import { Cohorts } from "../../../components/cohorts";
import { FoundingChart } from "../../../components/founding-chart";
import { Logo } from "../../../components/logo";
import { Rail } from "../../../components/rail";
import { companyHref, plural, vendorHref, withCohort } from "../../../links";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ cohort?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const category = categoryById((await params).id);
  return category ? { title: `${category.label} used by leading companies`, description: `${category.label} used by leading technology companies, ranked by public evidence.`, alternates: { canonical: `/category/${category.id}` } } : {};
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const category = categoryById((await params).id);
  if (!category) notFound();
  const cohort = validCohort((await searchParams).cohort);
  const [cohorts, vendors, examples, counts] = await Promise.all([getCohorts(), getVendors(cohort, category.id), getVendorExamples(cohort, category.id, 8), getCategoryCounts()]);
  // Colored in ranking order, so each vendor's color matches its place in the list above it.
  const founding = vendors.length ? await getFoundingYears(cohort, category.id, vendors) : null;
  const byId = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const foundingHrefs = founding?.series.map((series) => (series.id === null ? null : vendorHref(byId.get(series.id)!))) ?? [];
  return (
    <>
      <section className="intro"><h1>{category.label}</h1><p>Ranked by the number of companies with public evidence of use. <Link href={withCohort("/", `sector:tool:${category.id}`)}>See what these vendors use themselves</Link>.</p></section>
      <Cohorts cohorts={cohorts} current={cohort} path={`/category/${category.id}`} />
      <div className="browse">
      <Rail counts={counts} cohort={cohort} current={category.id} />
      <div className="category-main">
      {vendors.length ? (
        <ol className="ranking">
          {vendors.map((vendor) => {
            const shown = examples.get(vendor.id) ?? [];
            return (
              <li key={vendor.id}>
                <Link className="vendor" href={vendorHref(vendor)}><Logo domain={vendor.domain} size={28} /><span>{vendor.name}</span></Link>
                <div className="measure"><span className="bar" style={{ width: `${(vendor.companies / vendors[0].companies) * 100}%` }} aria-hidden="true" /><strong>{plural(vendor.companies, "company", "companies")}</strong></div>
                <p>{shown.map((company, index) => <span key={company.id}>{index ? ", " : ""}<Link href={companyHref(company)}>{company.name}</Link></span>)}
                  {vendor.companies > shown.length ? <> and <Link href={vendorHref(vendor)}>{vendor.companies - shown.length} more</Link></> : null}</p>
              </li>
            );
          })}
        </ol>
      ) : <p className="empty">No public evidence in this category for this group yet. <Link href={withCohort(`/category/${category.id}`, "all")}>Show all companies</Link></p>}
      {founding ? <FoundingChart chart={founding} hrefs={foundingHrefs} category={category.label} /> : null}
      </div>
      </div>
    </>
  );
}
