import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache, Fragment } from "react";

import { alternativesTo, categoriesOf } from "../../../../../lib/stack/also";
import { COMPANY_PAGE, companyRows } from "../../../../../lib/stack/company-rows";
import { one, type Params } from "../../../../../lib/stack/finder";
import { pickPairs } from "../../../../../lib/stack/pairing";
import { categoryById, getCompanyTags, getPairing, getVendor, getVendorHistory, resolveAddress } from "../../../../../lib/stack/queries";
import { getCatalog, getKeptRates, getPairingBase, getPricing, getPricingCounts, getSwitches } from "../../../cached";
import { AboutFacts } from "../../../components/about";
import { CompanyFilter } from "../../../components/company-filter";
import { Correction } from "../../../components/correction";
import { HistoryChart } from "../../../components/history-chart";
import { JsonLd, breadcrumbData, itemListData } from "../../../components/json-ld";
import { Logo } from "../../../components/logo";
import { KeptSection } from "../../../components/kept";
import { PageNav } from "../../../components/page-nav";
import { PricingSection } from "../../../components/pricing";
import { PairedList } from "../../../components/paired-list";
import { SwitchList } from "../../../components/switch-list";
import { RoleSwitch } from "../../../components/role-switch";
import { PRICING_MIN_TOOLS } from "../../../sitemap";
import { SITE_URL } from "../../../brand";
import { companyHref, idFromToken, plural, pricingHref, vendorHref, versusHref } from "../../../links";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Params> };
const load = cache(async (token: string) => {
  const address = await resolveAddress("vendor", token, idFromToken);
  if (address?.redirect) permanentRedirect(`/vendor/${address.redirect}`);
  return address ? getVendor(address.id) : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const vendor = await load((await params).id);
  if (!vendor) return {};
  return { title: `Who uses ${vendor.name}`, description: `${plural(vendor.companies.length, "company", "companies")} with public evidence of using ${vendor.name}, and what they run beside it.`, alternates: { canonical: vendorHref(vendor) },
    // Uncategorised vendors are names read from documents and not yet reviewed, many of them not tools ("Guide", "12"). Kept off the index, and out of the sitemap, until categorised.
    robots: vendor.category && categoryById(vendor.category) ? undefined : { index: false } };
}

export default async function VendorPage({ params, searchParams }: Props) {
  const vendor = await load((await params).id);
  if (!vendor) notFound();
  const query = await searchParams;
  const category = vendor.category ? categoryById(vendor.category) : null;
  const [{ tags, byCompany }, history, pairing, pairingBase, catalog, switches, [pricing], priced, rates] = await Promise.all([getCompanyTags(vendor.id), getVendorHistory(vendor.id), getPairing(vendor.id), getPairingBase(), getCatalog(), getSwitches(), getPricing([vendor.id]), getPricingCounts(), getKeptRates()]);
  const comparable = category && (priced.find((row) => row.category === category.id)?.published ?? 0) >= PRICING_MIN_TOOLS;
  const moves = switches.filter((change) => [...change.dropped, ...change.added].some((tool) => tool.id === vendor.id));
  const kept = rates.tools.find((row) => row.id === vendor.id);
  const known = (id: string, kind: string) => (tags.some((tag) => tag.id === id && tag.kind === kind) ? id : "");
  const rivals = category ? alternativesTo(vendor, catalog, 5) : [];
  const others = categoriesOf(vendor).slice(1).flatMap((id) => categoryById(id) ?? []);
  // Tools that stand out among this vendor's customers. Without any, the plain "used beside it" list stays in the margin.
  const pairs = pickPairs(pairing.paired, pairing.customers, pairingBase);
  const beside = vendor.paired.length ? (
    <ol className="paired">
      {vendor.paired.slice(0, pairs ? 8 : 12).map((other) => (
        <li key={other.id}><Link href={vendorHref(other)}><Logo domain={other.domain} tool={other.name} /><span className="name">{other.name}</span><span className="count">{other.companies} of {vendor.companies.length}</span></Link></li>
      ))}
    </ol>
  ) : null;
  const showAside = !pairs && beside !== null;
  // Shown once enough companies have ever listed the vendor for the shares to mean something.
  const showHistory = history !== null && history.length >= 3 && Math.max(...history.map((row) => row.listing)) >= 3;
  const priceShown = pricing && (pricing.status === "public" || pricing.status === "contact");
  return (
    <>
      <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, ...(category ? [{ name: category.label, url: `${SITE_URL}/category/${category.id}` }] : []), { name: `Who uses ${vendor.name}`, url: SITE_URL + vendorHref(vendor) }])} />
      {vendor.companies.length ? <JsonLd data={itemListData(`Companies using ${vendor.name}`, vendor.companies.slice(0, 50).map((company) => ({ name: company.name, url: SITE_URL + companyHref(company) })))} /> : null}
      <section className="intro entity">
        <Logo domain={vendor.domain} tool={vendor.name} size={48} />
        <div>
          <h1>Who uses {vendor.name}</h1>
          {vendor.about?.description ? <p>{vendor.about.description}</p> : null}
          <p>{plural(vendor.companies.length, "company", "companies")} with public evidence.
            {category ? <> See all <Link href={`/category/${category.id}`}>{category.label}</Link>.{others.length ? <> Also in {others.map((other, index) => <Fragment key={other.id}>{index ? (index === others.length - 1 ? " and " : ", ") : ""}<Link href={`/category/${other.id}`}>{other.label}</Link></Fragment>)}.</> : null}</> : null}</p>
          {rivals.length ? <p className="sectors">{rivals.map((other) => <Link key={other.id} href={versusHref([vendor, other])}>{vendor.name} vs {other.name}</Link>)}</p> : null}
          {vendor.asCompany ? <RoleSwitch current="vendor" companyHref={companyHref(vendor.asCompany)} vendorHref={vendorHref(vendor)} tools={vendor.asCompany.tools} users={vendor.companies.length} /> : null}
        </div>
      </section>
      <AboutFacts host={vendor.domain} about={vendor.about} />
      <PageNav links={[pairs ? { href: "#paired", label: "Paired with" } : null, priceShown ? { href: "#pricing", label: "Pricing" } : null,
        showHistory ? { href: "#history-title", label: "Over time" } : null, moves.length ? { href: "#moves", label: "Moves" } : null]} />
      <div className={showAside ? "split" : "split solo"}>
        <section>
          <h2>Companies</h2>
          {vendor.companies.length ? (
            <CompanyFilter key={vendor.id} vendor={{ id: vendor.id, name: vendor.name, slug: vendor.slug }} tags={tags} total={vendor.companies.length}
              start={{ text: one(query.q).slice(0, 80), sector: known(one(query.sector), "sector"), list: known(one(query.list), "list") }}
              initial={companyRows(vendor.companies.slice(0, COMPANY_PAGE), byCompany)} />
          ) : <p className="empty">No indexed company is linked to {vendor.name} yet.</p>}
          {vendor.unlinked.length ? (
            <details className="unlinked">
              <summary>{plural(vendor.unlinked.length, "other published customer")}</summary>
              <p>{vendor.name} publishes stories about these customers, but they are not matched to a company in the index.</p>
              <ul>{vendor.unlinked.map((item) => <li key={item.url + item.name}><a href={item.url} target="_blank" rel="noopener noreferrer nofollow">{item.name}</a></li>)}</ul>
            </details>
          ) : null}
        </section>
        {showAside ? (
          <aside>
            <h2>Used beside it</h2>{beside}
          </aside>
        ) : null}
      </div>
      {pairs ? (
        <section className="pairs" id="paired">
          <div>
            <h2>Commonly paired with {vendor.name}</h2>
            <p className="lede">Tools that {vendor.name} customers use more often than companies in general, ranked by how much more.
              Counted over the {plural(pairs.customers, "customer")} with another known tool, against {pairingBase.companies.toLocaleString("en-US")} companies with two or more.</p>
            <PairedList vendor={vendor.name} rows={pairs.rows} customers={pairs.customers} companies={pairingBase.companies} max={pairs.max} step={pairs.step} />
          </div>
          <div>
            <h3>Most common overall</h3>
            {beside}
          </div>
        </section>
      ) : null}
      {pricing ? <PricingSection name={vendor.name} pricing={pricing} category={category?.id ?? null} compareHref={comparable ? pricingHref(category.id) : null} categoryLabel={category?.label ?? null} /> : null}
      {showHistory ? <HistoryChart years={history} vendor={vendor.name} /> : null}
      {kept ? <KeptSection name={vendor.name} row={kept} all={rates.all} moves={moves.length > 0} /> : null}
      {moves.length ? (
        <section className="block" id="moves">
          <div className="block-head"><h2>Moves to and from {vendor.name}</h2><Link className="more" href="/switches">All list changes</Link></div>
          <p className="lede">Companies whose published vendor list dropped one tool and added another of the same kind. The list does not say why, or that one replaced the other.</p>
          <SwitchList rows={moves.slice(0, 10)} focus={vendor.id} />
        </section>
      ) : null}
      <Correction kind="vendor" id={vendor.id} name={vendor.name} />
    </>
  );
}
