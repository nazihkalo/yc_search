import { DetailAnalytics } from "../../../../components/providers/detail-analytics";
import { cache, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SignUpButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  CalendarDays,
  Building2,
  Globe,
  MapPin,
  Users,
} from "lucide-react";

import { CompaniesForceGraphTab } from "../../../../components/graph/companies-force-graph-lazy";
import { CompanyLogo } from "../../../../components/company-logo";
import { CompanyLinksRow } from "../../../../components/dashboard/company-links-row";
import { FounderHeadshot } from "../../../../components/founders/founder-headshot";
import { ThemeToggle } from "../../../../components/theme-toggle";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../../components/ui/card";
import { badgeStyleFor, nodeColorFor } from "../../../../lib/colors";
import { buildCompanyLinks } from "../../../../lib/company-links";
import { sourceBadgeTone, sourceLabel } from "../../../../lib/company-source";
import { announcedLabel, foundedLabel, formatUsd, stageLabel, type FundingRound } from "../../../../lib/company-facts";
import { getCompanyDetail } from "../../../../lib/company-details";
import { absoluteUrl, jsonLd, metaDescription } from "../../../../lib/site";
import { facetHref, facetSlug, facetsOf } from "../../../../lib/directory";
import {
  extractDescriptionFromMarkdown,
  extractImagesFromMarkdown,
  extractUrlsFromMarkdown,
} from "../../../../lib/snapshot-utils";
import {
  SimilarCompaniesPanel,
  SimilarCompaniesSkeleton,
} from "./similar-companies";

// One database read shared by generateMetadata and the page.
const loadCompany = cache(getCompanyDetail);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const companyId = Number((await params).id);
  const company = Number.isFinite(companyId) ? await loadCompany(companyId) : null;
  // Thrown here, before the page streams, so a missing record answers 404 rather than 200.
  if (!company) notFound();
  const yc = company.batch ? ` (YC ${company.batch})` : "";
  const summary = company.one_liner?.trim() || company.long_description?.trim() || "";
  const description = metaDescription(
    `${company.name}${yc}${summary ? `: ${summary}` : ""}. Founders, tech stack and similar companies on YC Search.`,
  );
  const canonical = `/companies/${companyId}`;
  return {
    title: `${company.name}${yc}${summary ? ` – ${metaDescription(summary, 70)}` : ""} | YC Search`,
    description,
    alternates: { canonical },
    openGraph: { title: `${company.name}${yc}`, description, url: canonical, type: "website", siteName: "YC Search" },
  };
}

export default async function CompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { id } = await params;
  const { returnTo } = await searchParams;
  const companyId = Number(id);
  if (!Number.isFinite(companyId)) {
    notFound();
  }

  const safeReturnTo = returnTo && returnTo.startsWith("/") ? returnTo : "/dashboard";

  const company = await loadCompany(companyId);
  if (!company) {
    notFound();
  }

  // Profile pages are public. Text scraped from company and founder websites is
  // their copy, not ours, so it is left out of the HTML served to signed-out visitors.
  const signedIn = Boolean((await auth()).userId);
  // Tags with too few companies have no list page, so only those with one are linked.
  const tagPages = company.source_kind === "yc"
    ? new Set((await facetsOf("tag")).map((facet) => facet.slug))
    : new Set<string>();

  const quickLinks = buildCompanyLinks({
    website: company.website,
    ycUrl: company.url,
    snapshotWebsiteUrl: company.website_url_crawl4ai,
    contentMarkdown: company.content_markdown_crawl4ai,
    additionalContentMarkdown: company.content_markdown_yc_profile,
    ownLinks: company.site_links,
  });

  const description = company.long_description?.trim()
    || (company.content_markdown_crawl4ai
      ? extractDescriptionFromMarkdown(company.content_markdown_crawl4ai)
      : "")
    || company.site_description
    || "";
  // The one-liner is already at the top of the page.
  const longerDescription = description === company.one_liner?.trim() ? "" : description;

  const hasYcProfileContent =
    company.yc_profile_socials.length > 0
    || company.yc_profile_founders.length > 0
    || company.yc_profile_news_items.length > 0
    || company.yc_profile_launches.length > 0
    || company.yc_founder_answers.length > 0
    || company.yc_photos.length > 0
    || Boolean(company.yc_partner)
    || Boolean(company.content_markdown_yc_profile);

  const sameAs = [company.url, company.site_linkedin_url, company.site_x_url, company.site_github_url, company.site_youtube_url].filter((url): url is string => Boolean(url));

  return (
    <div className="mx-auto min-h-screen w-full max-w-[1280px] space-y-8 px-4 py-6 sm:px-6 lg:px-8">
      <DetailAnalytics kind="company" id={companyId} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: company.name,
          url: company.website ?? undefined,
          description: company.one_liner ?? company.long_description ?? undefined,
          logo: company.small_logo_thumb_url ?? undefined,
          location: company.all_locations ?? undefined,
          sameAs: sameAs.length ? sameAs : undefined,
          foundingDate: company.source_kind !== "yc" && company.founded && !company.founded.approximate ? String(company.founded.year) : undefined,
          mainEntityOfPage: absoluteUrl(`/companies/${companyId}`),
        })}
      />
      <div className="flex items-center justify-between gap-4">
        <Button
          asChild
          type="button"
          variant="outline"
          className="rounded-full border-border/60 bg-background/60 backdrop-blur"
        >
          <Link href={safeReturnTo}>
            <ArrowLeft className="size-4" />
            Back to search
          </Link>
        </Button>
        <ThemeToggle />
      </div>

      <Hero company={company} quickLinks={quickLinks} />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          <DescriptionSection description={longerDescription} tags={company.tags} tagPages={tagPages} />

          {signedIn && (company.content_markdown_crawl4ai || company.scrape_error_crawl4ai) ? (
            <WebsiteSnapshotCard
              websiteUrl={company.website_url_crawl4ai ?? company.website}
              scrapedAt={company.scraped_at_crawl4ai}
              scrapeError={company.scrape_error_crawl4ai}
              contentMarkdown={company.content_markdown_crawl4ai}
            />
          ) : null}

          {hasYcProfileContent ? (
            <YcProfileSection
              founders={company.yc_profile_founders}
              enrichedFounders={signedIn
                ? company.enriched_founders
                : company.enriched_founders.map((founder) => ({ ...founder, siteSnapshot: null }))}
              launches={company.yc_profile_launches}
              news={company.yc_profile_news_items}
              socials={company.yc_profile_socials}
              partner={company.yc_partner}
              photos={company.yc_photos}
              answers={company.yc_founder_answers}
              fallbackMarkdown={company.content_markdown_yc_profile}
              profileUrl={company.website_url_yc_profile ?? company.url}
              scrapedAt={company.scraped_at_yc_profile}
            />
          ) : null}

          {company.funding_rounds.length > 0 ? <FundingSection rounds={company.funding_rounds} /> : null}

          {company.vendors.length > 0 ? (
            <VendorIntelligenceSection vendors={company.vendors} />
          ) : null}

          <Card className="overflow-hidden border-border/60 bg-card/80">
            <CardHeader>
              <CardTitle className="text-xl">Embedding neighborhood</CardTitle>
              <CardDescription>
                The 40 most semantically similar companies, drawn from the same 3D graph used across the app. Click a node to open it.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="relative h-[540px] w-full border-t border-border/50">
                {signedIn ? (
                  <CompaniesForceGraphTab
                    baseQueryString={`focusId=${companyId}&maxNodes=40&k=5`}
                    returnToPath={`/companies/${companyId}`}
                  />
                ) : (
                  // The graph API stays behind sign-in, so a visitor from search sees the way in instead.
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                    <p className="max-w-sm text-sm text-muted-foreground">
                      Sign up free to explore the map of companies like {company.name}.
                    </p>
                    <SignUpButton mode="modal">
                      <button
                        type="button"
                        className="h-9 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-primary"
                      >
                        Explore the map
                      </button>
                    </SignUpButton>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <MetaSidebar company={company} />

          <Card className="border-border/60 bg-card/80">
            <CardHeader className="pb-3">
              <CardTitle className="text-xl">Similar companies</CardTitle>
              <CardDescription>
                Semantic neighbors from embeddings over metadata, web snapshots, and YC profile content.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Suspense fallback={<SimilarCompaniesSkeleton />}>
                <SimilarCompaniesPanel companyId={companyId} />
              </Suspense>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

type CompanyDetail = NonNullable<Awaited<ReturnType<typeof getCompanyDetail>>>;

function Hero({
  company,
  quickLinks,
}: {
  company: CompanyDetail;
  quickLinks: ReturnType<typeof buildCompanyLinks>;
}) {
  const chips: Array<{ key: string; label: string; accent?: string; href?: string }> = [];
  // Batch and industry chips link to their public list pages; only YC companies have those.
  const isYc = company.source_kind === "yc";
  if (company.batch) chips.push({ key: "batch", label: company.batch, accent: `batch:${company.batch}`, href: isYc ? facetHref("batch", company.batch) : undefined });
  if (company.stage) chips.push({ key: "stage", label: company.stage, accent: `stage:${company.stage}` });
  if (company.industry) chips.push({ key: "industry", label: company.industry, accent: `ind:${company.industry}`, href: isYc && company.industry !== "Unspecified" ? facetHref("industry", company.industry) : undefined });
  if (company.status) chips.push({ key: "status", label: company.status, accent: `status:${company.status}` });
  chips.push({ key: "source", label: sourceLabel(company.source_kind), accent: sourceBadgeTone(company.source_kind) });

  return (
    <section className="relative overflow-hidden rounded-3xl border border-border/40 bg-gradient-to-br from-card via-card/70 to-primary/15 p-6 shadow-xl shadow-black/20 sm:p-10">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 -top-32 size-[420px] rounded-full bg-primary/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -left-12 bottom-0 h-40 w-[360px] rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        <div className="flex shrink-0 items-start gap-5">
          <CompanyLogo
            name={company.name}
            src={company.small_logo_thumb_url}
            website={company.website}
            className="size-20 rounded-2xl border-border/60 bg-background/60 text-lg font-semibold shadow-lg shadow-black/20 backdrop-blur"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            {company.top_company ? (
              <Badge variant="default" className="rounded-full">
                Top company
              </Badge>
            ) : null}
            {company.is_hiring ? (
              <Badge variant="success" className="rounded-full">
                Hiring
              </Badge>
            ) : null}
            {company.nonprofit ? (
              <Badge variant="secondary" className="rounded-full">
                Nonprofit
              </Badge>
            ) : null}
          </div>

          <h1
            className="mt-3 font-[family-name:var(--font-display)] text-5xl leading-[1.02] tracking-tight text-foreground sm:text-6xl"
          >
            {company.name}
          </h1>

          {company.one_liner ? (
            <p className="mt-4 max-w-2xl text-lg leading-snug text-muted-foreground sm:text-xl">
              {company.one_liner}
            </p>
          ) : null}

          {chips.length > 0 ? (
            <div className="mt-5 flex flex-wrap gap-2">
              {chips.map((chip) => {
                const badge = (
                  <Badge
                    key={chip.key}
                    variant="tinted"
                    className="border"
                    style={badgeStyleFor(chip.accent ?? chip.label)}
                  >
                    {chip.label}
                  </Badge>
                );
                return chip.href ? (
                  <Link key={chip.key} href={chip.href} className="transition hover:opacity-80">
                    {badge}
                  </Link>
                ) : badge;
              })}
            </div>
          ) : null}

          <div className="mt-6">
            <CompanyLinksRow links={quickLinks} />
          </div>
        </div>
      </div>
    </section>
  );
}

function DescriptionSection({
  description,
  tags,
  tagPages,
}: {
  description: string;
  tags: string[];
  tagPages: Set<string>;
}) {
  if (!description && tags.length === 0) return null;

  return (
    <section className="space-y-5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-[family-name:var(--font-display)] text-3xl italic tracking-tight text-foreground">
          What they do
        </h2>
      </div>
      {description ? (
        <div className="prose prose-invert max-w-none">
          {description.split(/\n{2,}/).map((paragraph, index) => (
            <p
              key={index}
              className="whitespace-pre-wrap text-lg leading-relaxed text-foreground/90"
            >
              {paragraph}
            </p>
          ))}
        </div>
      ) : null}

      {tags.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-2">
          {tags.map((tag) => {
            const badge = (
              <Badge
                key={`tag-${tag}`}
                variant="tinted"
                className="border"
                style={badgeStyleFor(`tag:${tag}`)}
              >
                {tag}
              </Badge>
            );
            return tagPages.has(facetSlug(tag)) ? (
              <Link key={`tag-${tag}`} href={facetHref("tag", tag)} className="transition hover:opacity-80">
                {badge}
              </Link>
            ) : badge;
          })}
        </div>
      ) : null}
    </section>
  );
}

function FundingSection({ rounds }: { rounds: FundingRound[] }) {
  return (
    <Card className="border-border/60 bg-card/80">
      <CardHeader>
        <CardTitle className="text-xl">Funding</CardTitle>
        <CardDescription>Rounds announced on the company&rsquo;s own site; there may be others.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border/50">
          {rounds.map((round, index) => {
            const when = announcedLabel(round.announced);
            return (
              <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{stageLabel(round.stage)}{when ? <span className="font-normal text-muted-foreground"> · {when}</span> : null}</p>
                  {round.lead_investors.length > 0 ? <p className="text-sm text-muted-foreground">Led by {round.lead_investors.join(", ")}</p> : null}
                </div>
                <div className="flex items-baseline gap-3 text-sm">
                  {round.amount_usd ? <span className="font-medium tabular-nums text-foreground">{formatUsd(round.amount_usd)}</span> : null}
                  {/^https?:\/\//i.test(round.source_url) ? (
                    <a href={round.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground transition hover:text-primary">
                      Source <ArrowUpRight className="size-3.5" />
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function MetaSidebar({ company }: { company: CompanyDetail }) {
  return (
    <Card className="border-border/60 bg-card/80">
      <CardHeader className="pb-3">
        <CardTitle className="text-xl">Snapshot</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-3">
          <MetaItem icon={<Building2 className="size-4" />} label="Status" value={company.status ?? "—"} />
          <MetaItem icon={<Building2 className="size-4" />} label="Source" value={sourceLabel(company.source_kind)} />
          <MetaItem
            icon={<Users className="size-4" />}
            label="Team size"
            value={company.team_size ? company.team_size.toLocaleString() : "—"}
          />
          <MetaItem icon={<MapPin className="size-4" />} label="Location" value={company.all_locations ?? "—"} />
          <MetaItem
            icon={<CalendarDays className="size-4" />}
            label={company.source_kind === "yc" ? "Launched" : "Founded"}
            value={company.source_kind === "yc"
              ? (company.launched_year ? String(company.launched_year) : "—")
              : (company.founded ? foundedLabel(company.founded) : "—")}
          />
          {company.funding ? (
            <MetaItem icon={<Briefcase className="size-4" />} label="Funding" value={company.funding} />
          ) : null}
          <MetaItem
            icon={<Briefcase className="size-4" />}
            label="Subindustry"
            value={company.subindustry ?? "—"}
            span={2}
          />
          {company.website ? (
            <MetaLink
              icon={<Globe className="size-4" />}
              label="Website"
              href={company.website}
              span={2}
            />
          ) : null}
          {company.url ? (
            <MetaLink
              icon={<ArrowUpRight className="size-4" />}
              label="YC profile"
              href={company.url}
              span={2}
            />
          ) : null}
          {company.source_url && company.source_url !== company.url ? (
            <MetaLink
              icon={<ArrowUpRight className="size-4" />}
              label={sourceLabel(company.source_kind)}
              href={company.source_url}
              span={2}
            />
          ) : null}
        </dl>

        {(company.industries.length > 0 || company.regions.length > 0) ? (
          <div className="mt-6 space-y-4 border-t border-border/60 pt-5">
            {company.industries.length > 0 ? (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                  Industries
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {company.industries.map((industry) => (
                    <Badge
                      key={industry}
                      variant="tinted"
                      className="border"
                      style={badgeStyleFor(`ind:${industry}`)}
                    >
                      {industry}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
            {company.regions.length > 0 ? (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                  Regions
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {company.regions.map((region) => (
                    <Badge key={region} variant="outline">
                      {region}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function MetaItem({
  icon,
  label,
  value,
  span = 1,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  span?: 1 | 2;
}) {
  return (
    <div className={span === 2 ? "col-span-2" : undefined}>
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="mt-1 text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}

function MetaLink({
  icon,
  label,
  href,
  span = 1,
}: {
  icon: React.ReactNode;
  label: string;
  href: string;
  span?: 1 | 2;
}) {
  return (
    <div className={span === 2 ? "col-span-2" : undefined}>
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="mt-1 truncate text-sm font-medium">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-foreground transition hover:text-primary"
        >
          <span className="truncate">{href.replace(/^https?:\/\//, "")}</span>
          <ArrowUpRight className="size-3.5 shrink-0" />
        </a>
      </dd>
    </div>
  );
}

function WebsiteSnapshotCard({
  websiteUrl,
  scrapedAt,
  scrapeError,
  contentMarkdown,
}: {
  websiteUrl: string | null;
  scrapedAt: string | null;
  scrapeError: string | null;
  contentMarkdown: string | null;
}) {
  const excerpt = contentMarkdown ? extractDescriptionFromMarkdown(contentMarkdown) : "";
  const images = contentMarkdown ? extractImagesFromMarkdown(contentMarkdown, 6) : [];
  const urls = contentMarkdown ? extractUrlsFromMarkdown(contentMarkdown).slice(0, 10) : [];
  const scrapedLabel = scrapedAt ? new Date(scrapedAt).toLocaleDateString() : null;

  return (
    <Card className="border-border/60 bg-card/80">
      <CardHeader className="space-y-1">
        <div className="flex items-baseline justify-between gap-3">
          <CardTitle className="text-xl">From their website</CardTitle>
          {scrapedLabel ? (
            <span className="text-xs text-muted-foreground">Scraped {scrapedLabel}</span>
          ) : null}
        </div>
        {websiteUrl ? (
          <a
            href={websiteUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            {websiteUrl.replace(/^https?:\/\//, "")}
            <ArrowUpRight className="size-3.5" />
          </a>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-5">
        {scrapeError ? (
          <p className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            Scrape error: {scrapeError}
          </p>
        ) : null}

        {images.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {images.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={src}
                src={src}
                alt=""
                className="aspect-video w-full rounded-xl border border-border/50 bg-muted/30 object-cover"
                loading="lazy"
              />
            ))}
          </div>
        ) : null}

        {excerpt ? (
          <div className="prose prose-invert max-w-none">
            <p className="whitespace-pre-wrap text-base leading-relaxed text-foreground/90">
              {excerpt}
            </p>
          </div>
        ) : null}

        {urls.length > 0 ? (
          <details className="group rounded-2xl border border-border/60 bg-background/40 p-4">
            <summary className="cursor-pointer list-none text-sm font-medium text-foreground">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground group-open:text-foreground">
                <Globe className="size-3.5" />
                {urls.length} link{urls.length === 1 ? "" : "s"} found
              </span>
            </summary>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {urls.map((url) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-border/60 bg-background/60 px-2.5 py-1 text-xs text-muted-foreground transition hover:text-foreground"
                >
                  {url.replace(/^https?:\/\//, "").slice(0, 48)}
                </a>
              ))}
            </div>
          </details>
        ) : null}

        {contentMarkdown ? (
          <details className="group rounded-2xl border border-border/60 bg-background/40 p-4">
            <summary className="cursor-pointer list-none text-sm font-medium text-foreground">
              <span className="text-muted-foreground group-open:text-foreground">Full snapshot</span>
            </summary>
            <div className="mt-3 max-h-[420px] overflow-auto rounded-xl bg-background/70 p-3">
              <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                {contentMarkdown}
              </pre>
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

function VendorIntelligenceSection({
  vendors,
}: {
  vendors: CompanyDetail["vendors"];
}) {
  return (
    <Card className="border-border/60 bg-card/80">
      <CardHeader>
        <CardTitle className="text-xl">Vendors and subprocessors</CardTitle>
        <CardDescription>
          Evidence-backed vendor relationships found from trust, security, legal, and privacy pages.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {vendors.map((vendor) => (
          <div key={`${vendor.id}-${vendor.relationshipType}-${vendor.evidenceUrl ?? ""}`} className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{vendor.name}</p>
                {vendor.domain ? (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{vendor.domain}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="muted">{vendor.category}</Badge>
                <Badge variant="outline">{vendor.relationshipType.replace(/_/g, " ")}</Badge>
              </div>
            </div>
            {vendor.evidenceSnippet ? (
              <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                {vendor.evidenceSnippet}
              </p>
            ) : null}
            {vendor.evidenceUrl ? (
              <a
                href={vendor.evidenceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-sm text-primary hover:underline"
              >
                Evidence
                <ArrowUpRight className="size-3.5" />
              </a>
            ) : null}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function YcProfileSection({
  founders,
  enrichedFounders,
  launches,
  news,
  socials,
  partner,
  photos,
  answers,
  fallbackMarkdown,
  profileUrl,
  scrapedAt,
}: {
  founders: CompanyDetail["yc_profile_founders"];
  enrichedFounders: CompanyDetail["enriched_founders"];
  launches: CompanyDetail["yc_profile_launches"];
  news: CompanyDetail["yc_profile_news_items"];
  socials: CompanyDetail["yc_profile_socials"];
  partner: CompanyDetail["yc_partner"];
  photos: CompanyDetail["yc_photos"];
  answers: CompanyDetail["yc_founder_answers"];
  fallbackMarkdown: string | null;
  profileUrl: string | null;
  scrapedAt: string | null;
}) {
  const scrapedLabel = scrapedAt ? new Date(scrapedAt).toLocaleDateString() : null;

  return (
    <Card className="border-border/60 bg-card/80">
      <CardHeader>
        <div className="flex items-baseline justify-between gap-3">
          <CardTitle className="text-xl">On Y Combinator</CardTitle>
          {scrapedLabel ? (
            <span className="text-xs text-muted-foreground">Scraped {scrapedLabel}</span>
          ) : null}
        </div>
        {profileUrl ? (
          <a
            href={profileUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            {profileUrl.replace(/^https?:\/\//, "")}
            <ArrowUpRight className="size-3.5" />
          </a>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-6">
        {socials.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {socials.map((link) => (
              <a
                key={`social-${link.label}-${link.url}`}
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/60 px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
              >
                {link.label}
                <ArrowUpRight className="size-3" />
              </a>
            ))}
          </div>
        ) : null}

        {partner ? (
          <div className="flex items-center gap-3">
            <FounderHeadshot name={partner.name} src={partner.headshotUrl} size="sm" />
            <div>
              <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">Primary YC partner</p>
              <p className="text-sm font-medium text-foreground">{partner.name}</p>
            </div>
          </div>
        ) : null}

        {enrichedFounders.length > 0 ? (
          <EnrichedFoundersSection founders={enrichedFounders} />
        ) : founders.length > 0 ? (
          <section>
            <h3 className="font-[family-name:var(--font-display)] text-2xl italic tracking-tight text-foreground">
              Founders
            </h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {founders.map((founder) => (
                <div
                  key={founder.fullName}
                  className="rounded-2xl border border-border/50 bg-background/40 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{founder.fullName}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {founder.title ?? "Founder"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      {founder.linkedinUrl ? (
                        <a
                          href={founder.linkedinUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center rounded-full border border-border/60 bg-background/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition hover:text-foreground"
                        >
                          in
                        </a>
                      ) : null}
                      {founder.twitterUrl ? (
                        <a
                          href={founder.twitterUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center rounded-full border border-border/60 bg-background/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition hover:text-foreground"
                        >
                          X
                        </a>
                      ) : null}
                    </div>
                  </div>
                  {founder.bio ? (
                    <p className="mt-3 line-clamp-5 text-sm leading-relaxed text-muted-foreground">
                      {founder.bio}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {answers.length > 0 ? (
          <section>
            <h3 className="font-[family-name:var(--font-display)] text-2xl italic tracking-tight text-foreground">
              Hear from the founders
            </h3>
            <div className="mt-4 space-y-4">
              {answers.map((item) => (
                <div key={item.question} className="rounded-2xl border border-border/50 bg-background/40 p-4">
                  <p className="text-sm font-semibold text-foreground">{item.question}</p>
                  <p className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{item.answer}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {photos.length > 0 ? (
          <section>
            <h3 className="font-[family-name:var(--font-display)] text-2xl italic tracking-tight text-foreground">
              Photos
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {photos.map((photo) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={photo.id}
                  src={photo.url}
                  alt="Company photo from Y Combinator"
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-2xl border border-border/50 object-cover"
                />
              ))}
            </div>
          </section>
        ) : null}

        {launches.length > 0 ? (
          <section>
            <h3 className="font-[family-name:var(--font-display)] text-2xl italic tracking-tight text-foreground">
              Launches
            </h3>
            <div className="mt-4 space-y-3">
              {launches.map((launch) => (
                <div
                  key={`${launch.title}-${launch.url ?? launch.publishedAt ?? ""}`}
                  className="rounded-2xl border border-border/50 bg-background/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{launch.title}</p>
                      {launch.tagline ? (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {launch.tagline}
                        </p>
                      ) : null}
                      {launch.publishedAt || launch.voteCount != null ? (
                        <p className="mt-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
                          {[
                            launch.publishedAt ? new Date(launch.publishedAt).toLocaleDateString() : null,
                            launch.voteCount != null ? `${launch.voteCount} votes` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {launch.url ? (
                        <a
                          href={launch.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-background/70 px-3 py-1 text-xs text-muted-foreground transition hover:text-foreground"
                        >
                          Open
                          <ArrowUpRight className="size-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                  {launch.body ? (
                    <details className="mt-3">
                      <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground hover:text-foreground">
                        Read the launch post
                      </summary>
                      <p className="mt-2 max-h-[480px] overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                        {launch.body}
                      </p>
                    </details>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {news.length > 0 ? (
          <section>
            <h3 className="font-[family-name:var(--font-display)] text-2xl italic tracking-tight text-foreground">
              In the news
            </h3>
            <ul className="mt-4 divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/50 bg-background/30">
              {news.map((item) => (
                <li key={`${item.title}-${item.url ?? item.date ?? ""}`} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{item.title}</p>
                      {item.date ? (
                        <p className="mt-1 text-xs text-muted-foreground">{item.date}</p>
                      ) : null}
                    </div>
                    {item.url ? (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        Read
                        <ArrowUpRight className="size-3.5" />
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {enrichedFounders.length === 0 && founders.length === 0 && launches.length === 0 && news.length === 0 && fallbackMarkdown ? (
          <details className="group rounded-2xl border border-border/60 bg-background/40 p-4">
            <summary className="cursor-pointer list-none text-sm font-medium text-foreground">
              <span className="text-muted-foreground group-open:text-foreground">
                YC profile snapshot (raw)
              </span>
            </summary>
            <div className="mt-3 max-h-[420px] overflow-auto rounded-xl bg-background/70 p-3">
              <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                {fallbackMarkdown}
              </pre>
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

function EnrichedFoundersSection({
  founders,
}: {
  founders: CompanyDetail["enriched_founders"];
}) {
  return (
    <section>
      <h3 className="font-[family-name:var(--font-display)] text-2xl italic tracking-tight text-foreground">
        Founders
      </h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {founders.map((founder) => (
          <div
            key={founder.id}
            className="rounded-2xl border border-border/50 bg-background/40 p-4"
          >
            <div className="flex items-start gap-3">
              <Link href={`/founders/${founder.id}`} aria-label={`${founder.fullName} profile`}>
                <FounderAvatar founder={founder} />
              </Link>
              <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/founders/${founder.id}`} className="font-semibold text-foreground hover:text-primary hover:underline">
                    {founder.fullName}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {founder.title ?? "Founder"}
                    {founder.isActive ? "" : " · former founder"}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {founder.linkedinUrl ? (
                      <FounderPill href={founder.linkedinUrl} label="in" />
                    ) : null}
                    {founder.twitterUrl ? (
                      <FounderPill href={founder.twitterUrl} label="X" />
                    ) : null}
                    {founder.githubUrl ? (
                      <FounderPill href={founder.githubUrl} label="gh" />
                    ) : null}
                    {founder.personalSiteUrl ? (
                      <FounderPill href={founder.personalSiteUrl} label="site" />
                    ) : null}
                    {founder.wikipediaUrl ? (
                      <FounderPill href={founder.wikipediaUrl} label="wiki" />
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {founder.bio ? (
              <p className="mt-3 line-clamp-5 text-sm leading-relaxed text-muted-foreground">
                {founder.bio}
              </p>
            ) : null}

            {founder.background ? (
              <div className="mt-3 rounded-xl border border-border/50 bg-background/30 p-3 text-xs">
                {founder.background.summary ? (
                  <p className="text-muted-foreground">{founder.background.summary}</p>
                ) : null}
                {founder.background.previousCompanies.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
                      Previously
                    </p>
                    <ul className="mt-1 space-y-0.5 text-muted-foreground">
                      {founder.background.previousCompanies.slice(0, 5).map((entry, idx) => (
                        <li key={`${founder.id}-prev-${idx}`}>
                          <span className="font-medium text-foreground">{entry.name}</span>
                          {entry.role ? <span> — {entry.role}</span> : null}
                          {entry.years ? <span className="text-muted-foreground/70"> ({entry.years})</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {founder.background.education.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
                      Education
                    </p>
                    <ul className="mt-1 space-y-0.5 text-muted-foreground">
                      {founder.background.education.slice(0, 3).map((entry, idx) => (
                        <li key={`${founder.id}-edu-${idx}`}>
                          <span className="font-medium text-foreground">{entry.school}</span>
                          {entry.degree || entry.field ? (
                            <span> — {[entry.degree, entry.field].filter(Boolean).join(", ")}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {founder.background.notableActivities.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
                      Notable
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                      {founder.background.notableActivities.slice(0, 4).map((activity, idx) => (
                        <li key={`${founder.id}-act-${idx}`}>{activity}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}

            {founder.github ? (
              <div className="mt-3 rounded-xl border border-border/50 bg-background/30 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span className="font-medium text-foreground">@{founder.github.username}</span>
                  {founder.github.publicRepos != null ? (
                    <span>{founder.github.publicRepos} repos</span>
                  ) : null}
                  {founder.github.followers != null ? (
                    <span>{founder.github.followers} followers</span>
                  ) : null}
                  {founder.github.topLanguages.slice(0, 3).map((entry) => (
                    <span
                      key={`${founder.id}-lang-${entry.language}`}
                      className="rounded-full border border-border/60 px-2 py-0.5 text-[10px]"
                    >
                      {entry.language}
                    </span>
                  ))}
                </div>
                {founder.github.bio ? (
                  <p className="mt-2 line-clamp-2 text-muted-foreground">
                    {founder.github.bio}
                  </p>
                ) : null}
                {founder.github.topRepos.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {founder.github.topRepos.slice(0, 3).map((repo) => (
                      <li key={`${founder.id}-repo-${repo.url}`}>
                        <a
                          href={repo.url}
                          target="_blank"
                          rel="noreferrer"
                          className="group flex items-start justify-between gap-2 text-muted-foreground hover:text-foreground"
                        >
                          <span className="min-w-0 truncate">
                            <span className="font-medium text-foreground/90 group-hover:text-foreground">
                              {repo.name}
                            </span>
                            {repo.description ? (
                              <span className="ml-1 text-muted-foreground/80">
                                · {repo.description}
                              </span>
                            ) : null}
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground/80">
                            ★ {repo.stars}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {founder.mentions.length > 0 ? (
              <div className="mt-3">
                <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
                  Mentioned in
                </p>
                <ul className="mt-2 space-y-1.5">
                  {founder.mentions.slice(0, 4).map((mention) => (
                    <li key={`${founder.id}-mention-${mention.url}`}>
                      <a
                        href={mention.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-start gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <span className="line-clamp-1">
                          {mention.title ?? mention.url}
                          <span className="ml-1 text-[10px] text-muted-foreground/70">({mention.kind})</span>
                        </span>
                        <ArrowUpRight className="mt-0.5 size-3 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {founder.siteSnapshot?.contentMarkdown ? (
              <details className="mt-3 rounded-xl border border-border/50 bg-background/30 p-3">
                <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground hover:text-foreground">
                  Personal site excerpt
                </summary>
                <p className="mt-2 line-clamp-[10] whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {founder.siteSnapshot.contentMarkdown.slice(0, 2000)}
                </p>
              </details>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function FounderPill({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center rounded-full border border-border/60 bg-background/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition hover:text-foreground"
    >
      {label}
    </a>
  );
}

function FounderAvatar({
  founder,
}: {
  founder: CompanyDetail["enriched_founders"][number];
}) {
  const githubAvatar = founder.headshotUrl
    ?? (founder.github?.username ? `https://github.com/${founder.github.username}.png?size=160` : null);

  if (githubAvatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={githubAvatar}
        alt={`${founder.fullName} profile photo`}
        className="size-14 shrink-0 rounded-2xl border border-border/60 bg-background/60 object-cover shadow-sm"
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    );
  }

  const color = nodeColorFor(founder.fullName);
  const initials = founder.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border/60 text-sm font-semibold shadow-sm"
      style={{
        backgroundColor: `color-mix(in oklch, ${color} 22%, transparent)`,
        color,
      }}
      aria-hidden
    >
      {initials || "·"}
    </div>
  );
}
