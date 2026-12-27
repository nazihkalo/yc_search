import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { inCategory } from "../../../../../lib/stack/also";
import { categoryById, validCohort } from "../../../../../lib/stack/queries";
import { getCategoryCounts, getCohorts, getFoundingYears, getPricingCounts, getToolMap, getVendorExamples, getVendors } from "../../../cached";
import { AlsoTools } from "../../../components/also-tools";
import { Cohorts } from "../../../components/cohorts";
import { JsonLd, breadcrumbData, itemListData } from "../../../components/json-ld";
import { FoundingChart } from "../../../components/founding-chart";
import { Logo } from "../../../components/logo";
import { ToolMapSection } from "../../../components/tool-map-section";
import { Rail } from "../../../components/rail";
import { SITE_URL } from "../../../brand";
import { PRICING_MIN_TOOLS } from "../../../sitemap";
import { companyHref, plural, pricingHref, vendorHref, withCohort } from "../../../links";

export const dynamic = "force-dynamic";
const FOLD_AFTER = 8;
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ cohort?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const category = categoryById((await params).id);
  return category ? { title: `${category.label} used by leading companies`, description: `${category.label} used by leading technology companies, ranked by public evidence.`, alternates: { canonical: `/category/${category.id}` } } : {};
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const category = categoryById((await params).id);
  if (!category) notFound();
  const cohort = validCohort((await searchParams).cohort);
  const [cohorts, vendors, examples, counts, priced, map, everyVendor] = await Promise.all([getCohorts(), getVendors(cohort, category.id), getVendorExamples(cohort, category.id, 8), getCategoryCounts(), getPricingCounts(), getToolMap(), getVendors(cohort)]);
  const also = everyVendor.filter((vendor) => vendor.category !== category.id && inCategory(vendor, category.id));
  // Colored in ranking order, so each vendor's color matches its place in the list above it.
  const founding = vendors.length ? await getFoundingYears(cohort, category.id, vendors) : null;
  const byId = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const foundingHrefs = founding?.series.map((series) => (series.id === null ? null : vendorHref(byId.get(series.id)!))) ?? [];
  // Long lists fold after the leaders so the founding-year chart stays in view; short ones show whole.
  const top = vendors.length > FOLD_AFTER + 2 ? vendors.slice(0, FOLD_AFTER) : vendors;
  const rest = vendors.slice(top.length);
  const row = (vendor: (typeof vendors)[number]) => {
    const shown = examples.get(vendor.id) ?? [];
    return (
      <li key={vendor.id}>
        <Link className="vendor" href={vendorHref(vendor)}><Logo domain={vendor.domain} tool={vendor.name} size={28} /><span>{vendor.name}</span></Link>
        <div className="measure"><span className="bar" style={{ width: `${(vendor.companies / vendors[0].companies) * 100}%` }} aria-hidden="true" /><strong>{plural(vendor.companies, "company", "companies")}</strong></div>
        <p>{shown.map((company, index) => <span key={company.id}>{index ? ", " : ""}<Link href={companyHref(company)}>{company.name}</Link></span>)}
          {vendor.companies > shown.length ? <> and <Link href={vendorHref(vendor)}>{vendor.companies - shown.length} more</Link></> : null}</p>
      </li>
    );
  };
  return (
    <>
      <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, { name: category.label, url: `${SITE_URL}/category/${category.id}` }])} />
      {vendors.length ? <JsonLd data={itemListData(`${category.label} used by leading companies`, vendors.slice(0, 50).map((vendor) => ({ name: vendor.name, url: SITE_URL + vendorHref(vendor) })))} /> : null}
      <section className="intro"><h1>{category.label}</h1><p>Ranked by the number of companies with public evidence of use.</p>
        <p className="onward">{(priced.find((row) => row.category === category.id)?.published ?? 0) >= PRICING_MIN_TOOLS ? <Link href={pricingHref(category.id)}>Compare prices</Link> : null}{founding ? <a href="#founding-title">By founding year</a> : null}<Link href={withCohort("/", `sector:tool:${category.id}`)}>What these vendors use themselves</Link></p></section>
      <Cohorts cohorts={cohorts} current={cohort} path={`/category/${category.id}`} />
      <div className="browse">
      <Rail counts={counts} cohort={cohort} current={category.id} />
      <div className="category-main">
      {vendors.length ? (
        <>
          <ol className="ranking">{top.map(row)}</ol>
          {rest.length ? (
            <details className="more-vendors">
              <summary><span className="when-closed">Show all {vendors.length} vendors</span><span className="when-open">Show only the top {top.length}</span></summary>
              <ol className="ranking" start={top.length + 1}>{rest.map(row)}</ol>
            </details>
          ) : null}
        </>
      ) : <p className="empty">No public evidence in this category for this group yet. <Link href={withCohort(`/category/${category.id}`, "all")}>Show all companies</Link></p>}
      <AlsoTools tools={also} category={category} />
      {/* The map describes every company, so a narrowed list goes without it. */}
      {cohort === "all" ? <ToolMapSection map={map} category={category} /> : null}
      {founding ? <FoundingChart chart={founding} hrefs={foundingHrefs} category={category.label} /> : null}
      </div>
      </div>
    </>
  );
}
