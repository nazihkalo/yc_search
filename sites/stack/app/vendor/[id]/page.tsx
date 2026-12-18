import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";

import { categoryById, getVendor, resolveAddress } from "../../../../../lib/stack/queries";
import { EvidenceLinks } from "../../../components/evidence";
import { Logo } from "../../../components/logo";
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
  return vendor ? { title: `Who uses ${vendor.name}`, description: `${plural(vendor.companies.length, "company", "companies")} with public evidence of using ${vendor.name}, and what they run beside it.`, alternates: { canonical: vendorHref(vendor) } } : {};
}

export default async function VendorPage({ params }: Props) {
  const vendor = await load((await params).id);
  if (!vendor) notFound();
  const category = vendor.category ? categoryById(vendor.category) : null;
  return (
    <>
      <section className="intro entity">
        <Logo domain={vendor.domain} size={48} />
        <div>
          <h1>Who uses {vendor.name}</h1>
          <p>{plural(vendor.companies.length, "company", "companies")} with public evidence.
            {category ? <> See all <Link href={`/category/${category.id}`}>{category.label.toLowerCase()}</Link>.</> : null}</p>
        </div>
      </section>
      <div className="split">
        <section>
          <h2>Companies</h2>
          {vendor.companies.length ? (
            <table className="ledger">
              <thead><tr><th scope="col">Company</th><th scope="col">What it does</th><th scope="col">Evidence</th></tr></thead>
              <tbody>
                {vendor.companies.map((company) => (
                  <tr key={company.id}>
                    <th scope="row"><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} />{company.name}</Link></th>
                    <td>{company.one_liner}</td>
                    <td><EvidenceLinks evidence={company.evidence} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="empty">No indexed company is linked to {vendor.name} yet.</p>}
        </section>
        <aside>
          {vendor.paired.length ? (
            <>
              <h2>Used beside it</h2>
              <ol className="paired">
                {vendor.paired.map((other) => (
                  <li key={other.id}><Link href={vendorHref(other)}><Logo domain={other.domain} /><span className="name">{other.name}</span><span className="count">{other.companies} of {vendor.companies.length}</span></Link></li>
                ))}
              </ol>
            </>
          ) : null}
          {vendor.unlinked.length ? (
            <details>
              <summary>{plural(vendor.unlinked.length, "other published customer")}</summary>
              <p>{vendor.name} publishes stories about these customers, but they are not matched to a company in the index.</p>
              <ul>{vendor.unlinked.map((item) => <li key={item.url + item.name}><a href={item.url} target="_blank" rel="noopener noreferrer nofollow">{item.name}</a></li>)}</ul>
            </details>
          ) : null}
        </aside>
      </div>
    </>
  );
}
