import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  FACET_PATH,
  type Facet,
  type FacetKind,
  facetCompanies,
  facetHref,
  facetsOf,
  facetStats,
  findFacet,
} from "../../lib/directory";
import { exploreHref } from "../../lib/explore-data";
import { absoluteUrl, jsonLd, metaDescription } from "../../lib/site";
import { AskLink } from "../shell/ask-link";
import { Badge } from "../ui/badge";

const KIND_TITLE: Record<FacetKind, string> = { batch: "batches", industry: "industries", tag: "tags" };

const fmt = (n: number) => n.toLocaleString("en-US");

const FILTER_PARAM: Record<FacetKind, string> = { batch: "batches", industry: "industries", tag: "tags" };

/** The dashboard with this list as its filter. A name with a comma cannot be a filter value: the URL splits on commas. */
function askHref(facet: Facet) {
  return facet.name.includes(",") ? "/dashboard" : `/dashboard?${FILTER_PARAM[facet.kind]}=${encodeURIComponent(facet.name)}`;
}

/** The Explore page with this list as its filter. "B2B -> Infrastructure" is a sub-industry there. */
function exploreFacetHref(facet: Facet) {
  const parts = facet.name.split(/\s*->\s*/);
  if (facet.kind === "industry" && parts.length > 1) return exploreHref({ sub: `${parts[0]}|${parts.at(-1)}` });
  return exploreHref({ [facet.kind]: facet.name });
}

function heading(facet: Facet) {
  if (facet.kind === "batch") return `Y Combinator ${facet.label} batch`;
  if (facet.kind === "industry") return `Y Combinator ${facet.label} startups`;
  return `Y Combinator startups in ${facet.label}`;
}

function membership(facet: Facet) {
  if (facet.kind === "batch") return `were in the ${facet.label} batch`;
  if (facet.kind === "industry") return `are filed under ${facet.label} in YC's directory`;
  return `are tagged ${facet.label} in YC's directory`;
}

export async function facetMetadata(kind: FacetKind, slug: string): Promise<Metadata> {
  const facet = await findFacet(kind, slug);
  // Thrown here, before the page streams, so a missing record answers 404 rather than 200.
  if (!facet) notFound();
  const canonical = facetHref(kind, facet.name);
  const description = metaDescription(
    `${fmt(facet.count)} Y Combinator companies ${membership(facet)}: what each one does, its batch and whether it is hiring.`,
  );
  return {
    title: `${heading(facet)} (${fmt(facet.count)} companies) | YC Search`,
    description,
    alternates: { canonical },
    openGraph: { title: heading(facet), description, url: canonical, type: "website", siteName: "YC Search" },
  };
}

export async function FacetPage({ kind, slug }: { kind: FacetKind; slug: string }) {
  const facet = await findFacet(kind, slug);
  if (!facet) notFound();
  const [companies, stats, siblings] = await Promise.all([facetCompanies(facet), facetStats(facet), facetsOf(kind)]);
  const url = absoluteUrl(facetHref(kind, facet.name));
  const breakdown = facet.kind === "batch" ? stats.industries : stats.batches;
  const breakdownKind: FacetKind = facet.kind === "batch" ? "industry" : "batch";
  const related = siblings.filter((other) => other.slug !== facet.slug).slice(0, 16);

  return (
    <main className="mx-auto w-full max-w-[1100px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: heading(facet),
          url,
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: stats.total,
            itemListElement: companies.slice(0, 100).map((company, index) => ({
              "@type": "ListItem",
              position: index + 1,
              url: absoluteUrl(`/companies/${company.id}`),
              name: company.name,
            })),
          },
        })}
      />

      <nav className="text-sm text-muted-foreground" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-foreground">YC Search</Link>
        {" / "}
        <Link href={FACET_PATH[kind]} className="hover:text-foreground">All {KIND_TITLE[kind]}</Link>
      </nav>

      <header className="space-y-4">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-foreground sm:text-5xl">
          {heading(facet)}
        </h1>
        <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground">
          {fmt(stats.total)} Y Combinator {stats.total === 1 ? "company" : "companies"} {membership(facet)}.{" "}
          {fmt(stats.active)} {stats.active === 1 ? "is" : "are"} active and {fmt(stats.hiring)}{" "}
          {stats.hiring === 1 ? "is" : "are"} hiring.
          {breakdown.length > 0 ? (
            <>
              {" "}By {breakdownKind === "batch" ? "batch" : "industry"}:{" "}
              {breakdown.map((row, index) => (
                <span key={row.name}>
                  {index > 0 ? ", " : ""}
                  <Link href={facetHref(breakdownKind, row.name)} className="underline-offset-4 hover:underline">
                    {row.name}
                  </Link>{" "}
                  ({fmt(row.count)})
                </span>
              ))}
              .
            </>
          ) : null}
        </p>
        <p className="text-sm text-muted-foreground">
          From YC&apos;s public company directory, refreshed nightly.
          {stats.total > companies.length ? ` Showing the ${fmt(companies.length)} most notable of ${fmt(stats.total)}.` : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <AskLink href={askHref(facet)}>Ask about these companies</AskLink>
          <Link href={exploreFacetHref(facet)} className="inline-flex h-9 items-center rounded-lg border border-border px-3.5 text-sm font-medium transition hover:border-primary">
            {stats.total > companies.length ? `Explore all ${fmt(stats.total)}` : "Filter and compare"}
          </Link>
        </div>
      </header>

      <ol className="divide-y divide-border/50 rounded-2xl border border-border/60 bg-card/70">
        {companies.map((company) => (
          <li key={company.id} className="flex items-start gap-4 p-4">
            {company.small_logo_thumb_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={company.small_logo_thumb_url}
                alt=""
                loading="lazy"
                className="size-10 shrink-0 rounded-lg border border-border/60 object-cover"
              />
            ) : (
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/60 text-xs font-semibold text-muted-foreground">
                {company.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <Link href={`/companies/${company.id}`} className="font-semibold text-foreground hover:text-primary">
                  {company.name}
                </Link>
                {company.batch && facet.kind !== "batch" ? (
                  <Link href={facetHref("batch", company.batch)} className="text-xs text-muted-foreground hover:text-foreground">
                    {company.batch}
                  </Link>
                ) : null}
                {company.industry && facet.kind !== "industry" ? (
                  <span className="text-xs text-muted-foreground">{company.industry}</span>
                ) : null}
                {company.is_hiring ? <Badge variant="success" className="rounded-full">Hiring</Badge> : null}
                {company.status && company.status !== "Active" ? (
                  <Badge variant="secondary" className="rounded-full">{company.status}</Badge>
                ) : null}
              </div>
              {company.one_liner ? <p className="mt-1 text-sm text-muted-foreground">{company.one_liner}</p> : null}
            </div>
          </li>
        ))}
      </ol>

      {related.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">More {KIND_TITLE[kind]}</h2>
          <div className="flex flex-wrap gap-2">
            {related.map((other) => (
              <Link
                key={other.slug}
                href={facetHref(kind, other.name)}
                className="rounded-full border border-border/60 px-3 py-1 text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground"
              >
                {other.label} <span className="text-xs">({fmt(other.count)})</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}

export function facetIndexMetadata(kind: FacetKind): Metadata {
  const title = `Y Combinator companies by ${kind} | YC Search`;
  return { title, alternates: { canonical: FACET_PATH[kind] }, description: `Every Y Combinator ${KIND_TITLE[kind]} with the companies in each.` };
}

export async function FacetIndex({ kind }: { kind: FacetKind }) {
  const facets = await facetsOf(kind);
  return (
    <main className="mx-auto w-full max-w-[1100px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <nav className="text-sm text-muted-foreground" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-foreground">YC Search</Link>
      </nav>
      <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-foreground">
        Y Combinator companies by {kind}
      </h1>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {facets.map((facet) => (
          <li key={facet.slug}>
            <Link
              href={facetHref(kind, facet.name)}
              className="flex items-baseline justify-between gap-3 rounded-xl border border-border/60 px-4 py-3 hover:border-primary/50"
            >
              <span className="text-foreground">{facet.label}</span>
              <span className="text-sm text-muted-foreground">{fmt(facet.count)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
