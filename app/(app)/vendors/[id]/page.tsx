import { DetailAnalytics } from "../../../../components/providers/detail-analytics";
import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Building2, Globe2, Layers3 } from "lucide-react";

import { VendorLogo } from "../../../../components/vendor-logo";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../../components/ui/card";
import { sourceLabel } from "../../../../lib/company-source";
import { getStack, stackCategoryHref } from "../../../../lib/yc-stack";
import { getVendorDetail, VENDOR_PAGE_LIMIT, type VendorDetailPayload } from "../../../../lib/vendor-analytics";
import { metaDescription } from "../../../../lib/site";

// Visitors, crawlers and AI fetchers get the most notable companies; the largest vendors have
// thousands, which made the page tens of MB. Signed-in users get every company.
const loadVendor = cache((vendorId: number, all: boolean) =>
  getVendorDetail(vendorId, { limit: all ? null : VENDOR_PAGE_LIMIT }),
);

async function isSignedIn() {
  return Boolean((await auth()).userId);
}

const fmt = (value: number) => value.toLocaleString("en-US");

/** "1,204 YC companies and 310 others": the split an answer about this vendor can quote. */
function ycSplit(vendor: VendorDetailPayload["vendor"]) {
  const yc = vendor.sourceCounts.yc ?? 0;
  const other = vendor.companyCount - yc;
  return `${fmt(yc)} Y Combinator ${yc === 1 ? "company" : "companies"} and ${fmt(other)} ${other === 1 ? "other" : "others"}`;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const vendorId = Number((await params).id);
  const detail = Number.isFinite(vendorId) ? await loadVendor(vendorId, await isSignedIn()) : null;
  // Thrown here, before the page streams, so a missing record answers 404 rather than 200.
  if (!detail) notFound();
  const { vendor } = detail;
  const description = metaDescription(
    `${vendor.companyCount} startups that use ${vendor.name} (${vendor.category}), with the evidence for each, on YC Search.`,
  );
  const canonical = `/vendors/${vendorId}`;
  return {
    title: `Startups that use ${vendor.name} (${vendor.companyCount} companies) | YC Search`,
    description,
    alternates: { canonical },
    openGraph: { title: `Startups that use ${vendor.name}`, description, url: canonical, type: "website", siteName: "YC Search" },
  };
}

export default async function VendorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { id } = await params;
  const { returnTo } = await searchParams;
  const stack = await getStack();
  const vendorId = Number(id);
  if (!Number.isFinite(vendorId)) {
    notFound();
  }

  const safeReturnTo = returnTo && returnTo.startsWith("/") ? returnTo : "/dashboard?tab=vendors";
  const signedIn = await isSignedIn();
  const detail = await loadVendor(vendorId, signedIn);
  if (!detail) {
    notFound();
  }

  const { vendor, companies } = detail;
  const hidden = vendor.companyCount - companies.length;

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1180px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <DetailAnalytics kind="vendor" id={vendorId} />
      <Button
        asChild
        type="button"
        variant="outline"
        className="rounded-full border-border/60 bg-background/60 backdrop-blur"
      >
        <Link href={safeReturnTo}>
          <ArrowLeft className="size-4" />
          Back to vendors
        </Link>
      </Button>

      <section className="rounded-2xl border border-border/60 bg-card/90 p-6 shadow-sm">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <VendorLogo name={vendor.name} domain={vendor.domain} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const stackCategory = stack.categories.find((category) => category.key === vendor.category);
                  return stackCategory ? (
                    <Link href={stackCategoryHref(stackCategory)} title={`${stackCategory.label} used by YC startups`}>
                      <Badge variant="secondary">{vendor.category}</Badge>
                    </Link>
                  ) : (
                    <Badge variant="secondary">{vendor.category}</Badge>
                  );
                })()}
                {Object.entries(vendor.sourceCounts).map(([source, count]) => (
                  <Badge key={source} variant="muted">
                    {sourceLabel(source)} {count}
                  </Badge>
                ))}
              </div>
              <h1 className="mt-3 font-[family-name:var(--font-display)] text-4xl font-semibold tracking-tight sm:text-5xl">
                {vendor.name}
              </h1>
              {vendor.domain ? (
                <a
                  href={`https://${vendor.domain}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-sm text-muted-foreground transition hover:text-primary"
                >
                  <Globe2 className="size-4" />
                  {vendor.domain}
                  <ArrowUpRight className="size-3.5" />
                </a>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:min-w-80">
            <StatTile
              icon={<Building2 className="size-4" />}
              label="Companies"
              value={vendor.companyCount}
            />
            <StatTile
              icon={<Layers3 className="size-4" />}
              label="Relationships"
              value={vendor.relationshipCount}
            />
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="space-y-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Companies using {vendor.name}</h2>
            <p className="text-sm text-muted-foreground">
              {fmt(vendor.companyCount)} {vendor.companyCount === 1 ? "company uses" : "companies use"} {vendor.name}:{" "}
              {ycSplit(vendor)}. Each is backed by trust, legal, privacy, security, or detected technology
              evidence, linked below.
              {hidden > 0 ? ` Showing the ${fmt(companies.length)} most notable.` : ""}
            </p>
          </div>

          <ol className="divide-y divide-border/50 rounded-2xl border border-border/60 bg-card/70">
            {companies.map((company) => (
              <li key={company.id} className="flex gap-3 p-4">
                <CompanyLogo name={company.name} logoUrl={company.logoUrl} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/companies/${company.id}?returnTo=${encodeURIComponent(`/vendors/${vendor.id}`)}`}
                      className="font-semibold text-foreground transition hover:text-primary"
                    >
                      {company.name}
                    </Link>
                    <Badge variant="outline">{sourceLabel(company.sourceKind)}</Badge>
                    {company.batch ? <Badge variant="muted">{company.batch}</Badge> : null}
                    {company.industry ? <Badge variant="muted">{company.industry}</Badge> : null}
                  </div>
                  {company.oneLiner ? (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{company.oneLiner}</p>
                  ) : null}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {company.relationshipTypes.map((type) => type.replace(/_/g, " ")).join(", ")}
                    {" · "}
                    {company.evidence.sourceType.replace(/_/g, " ")}, {(company.evidence.confidence * 100).toFixed(0)}% confidence
                    {company.evidence.url ? (
                      <>
                        {" · "}
                        <a
                          href={company.evidence.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-primary hover:underline"
                        >
                          Evidence
                          <ArrowUpRight className="size-3" />
                        </a>
                      </>
                    ) : null}
                  </p>
                  {company.evidence.snippet ? (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground/80">
                      {company.evidence.snippet}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>

          {hidden > 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-border/60 bg-card/70 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {fmt(hidden)} more {hidden === 1 ? "company uses" : "companies use"} {vendor.name}. Sign in free to see
                all {fmt(vendor.companyCount)}.
              </p>
              <SignInButton mode="modal">
                <button
                  type="button"
                  className="h-9 shrink-0 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-primary"
                >
                  See all companies
                </button>
              </SignInButton>
            </div>
          ) : null}
        </section>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <Card className="border-border/60 bg-card/80">
            <CardHeader>
              <CardTitle className="text-base">Source coverage</CardTitle>
              <CardDescription>Distinct companies by source.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {Object.entries(vendor.sourceCounts).map(([source, count]) => (
                <div key={source} className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{sourceLabel(source)}</span>
                  <span className="font-medium">{count.toLocaleString()}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-border/60 bg-card/80">
            <CardHeader>
              <CardTitle className="text-base">Relationship mix</CardTitle>
              <CardDescription>Evidence labels for this vendor.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {Object.entries(vendor.relationshipTypeCounts).map(([type, count]) => (
                <div key={type} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-muted-foreground">{type.replace(/_/g, " ")}</span>
                  <span className="font-medium">{count.toLocaleString()}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </aside>
      </div>
    </main>
  );
}

function StatTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-background/50 p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-xs font-medium uppercase tracking-[0.14em]">{label}</span>
      </div>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value.toLocaleString()}</p>
    </div>
  );
}

function CompanyLogo({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={`${name} logo`}
        className="size-11 shrink-0 rounded-xl border border-border/60 bg-background/70 object-cover"
      />
    );
  }

  return (
    <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/70 text-sm font-semibold text-muted-foreground">
      {name.slice(0, 2).toUpperCase()}
    </div>
  );
}
