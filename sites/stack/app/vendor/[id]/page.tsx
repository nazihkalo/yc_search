import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";

import { pickPairs } from "../../../../../lib/stack/pairing";
import { categoryById, getCompanyTags, getPairing, getVendor, getVendorHistory, resolveAddress } from "../../../../../lib/stack/queries";
import { getPairingBase } from "../../../cached";
import { CompanyFilter } from "../../../components/company-filter";
import { EvidenceLinks } from "../../../components/evidence";
import { HistoryChart } from "../../../components/history-chart";
import { JsonLd, breadcrumbData, itemListData } from "../../../components/json-ld";
import { Logo } from "../../../components/logo";
import { PairedList } from "../../../components/paired-list";
import { RoleSwitch } from "../../../components/role-switch";
import { SITE_URL } from "../../../brand";
import { companyHref, hostOf, idFromToken, plural, vendorHref } from "../../../links";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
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

export default async function VendorPage({ params }: Props) {
  const vendor = await load((await params).id);
  if (!vendor) notFound();
  const category = vendor.category ? categoryById(vendor.category) : null;
  const [{ tags, byCompany }, history, pairing, pairingBase] = await Promise.all([getCompanyTags(vendor.id), getVendorHistory(vendor.id), getPairing(vendor.id), getPairingBase()]);
  // Tools that stand out among this vendor's customers. Without any, the plain "used beside it" list stays in the margin.
  const pairs = pickPairs(pairing.paired, pairing.customers, pairingBase);
  const beside = vendor.paired.length ? (
    <ol className="paired">
      {vendor.paired.slice(0, pairs ? 8 : 12).map((other) => (
        <li key={other.id}><Link href={vendorHref(other)}><Logo domain={other.domain} /><span className="name">{other.name}</span><span className="count">{other.companies} of {vendor.companies.length}</span></Link></li>
      ))}
    </ol>
  ) : null;
  const showAside = (!pairs && beside !== null) || vendor.unlinked.length > 0;
  // Shown once enough companies have ever listed the vendor for the shares to mean something.
  const showHistory = history !== null && history.length >= 3 && Math.max(...history.map((row) => row.listing)) >= 3;
  const labels = new Map(tags.map((tag) => [tag.id, tag.label]));
  return (
    <>
      <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, ...(category ? [{ name: category.label, url: `${SITE_URL}/category/${category.id}` }] : []), { name: `Who uses ${vendor.name}`, url: SITE_URL + vendorHref(vendor) }])} />
      {vendor.companies.length ? <JsonLd data={itemListData(`Companies using ${vendor.name}`, vendor.companies.slice(0, 50).map((company) => ({ name: company.name, url: SITE_URL + companyHref(company) })))} /> : null}
      <section className="intro entity">
        <Logo domain={vendor.domain} size={48} />
        <div>
          <h1>Who uses {vendor.name}</h1>
          <p>{plural(vendor.companies.length, "company", "companies")} with public evidence.
            {category ? <> See all <Link href={`/category/${category.id}`}>{category.label.toLowerCase()}</Link>.</> : null}</p>
          {vendor.asCompany ? <RoleSwitch current="vendor" companyHref={companyHref(vendor.asCompany)} vendorHref={vendorHref(vendor)} tools={vendor.asCompany.tools} users={vendor.companies.length} /> : null}
        </div>
      </section>
      {showHistory ? <HistoryChart years={history} vendor={vendor.name} /> : null}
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
      <div className={showAside ? "split" : "split solo"}>
        <section>
          <h2>Companies</h2>
          {vendor.companies.length ? (
            <CompanyFilter noun={vendor.name} tags={tags}
              meta={vendor.companies.map((company) => ({ name: company.name, tags: byCompany.get(company.id) ?? [] }))}
              rows={vendor.companies.map((company) => (
                <tr key={company.id}>
                  <th scope="row"><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} />{company.name}</Link></th>
                  <td>{company.one_liner}
                    <span className="tags">{(byCompany.get(company.id) ?? []).filter((tag) => tag.startsWith("sector:")).slice(0, 3).map((tag) => <span key={tag}>{labels.get(tag)}</span>)}</span></td>
                  <td><EvidenceLinks evidence={company.evidence} /></td>
                </tr>
              ))} />
          ) : <p className="empty">No indexed company is linked to {vendor.name} yet.</p>}
        </section>
        {showAside ? (
          <aside>
            {!pairs && beside ? <><h2>Used beside it</h2>{beside}</> : null}
            {vendor.unlinked.length ? (
              <details>
                <summary>{plural(vendor.unlinked.length, "other published customer")}</summary>
                <p>{vendor.name} publishes stories about these customers, but they are not matched to a company in the index.</p>
                <ul>{vendor.unlinked.map((item) => <li key={item.url + item.name}><a href={item.url} target="_blank" rel="noopener noreferrer nofollow">{item.name}</a></li>)}</ul>
              </details>
            ) : null}
          </aside>
        ) : null}
      </div>
    </>
  );
}
