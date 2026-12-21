import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Briefcase, GraduationCap } from "lucide-react";

import { DetailAnalytics } from "../../../../components/providers/detail-analytics";
import { FounderHeadshot } from "../../../../components/founders/founder-headshot";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../../components/ui/card";
import { badgeStyleFor } from "../../../../lib/colors";
import { getFounderProfile, type FounderExperience } from "../../../../lib/founder-profile";
import { absoluteUrl, jsonLd, metaDescription } from "../../../../lib/site";

const loadFounder = cache(getFounderProfile);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const founderId = Number((await params).id);
  const founder = Number.isInteger(founderId) && founderId > 0 ? await loadFounder(founderId) : null;
  // Thrown here, before the page streams, so a missing record answers 404 rather than 200.
  if (!founder) notFound();
  const role = founder.currentPosition ?? founder.title ?? "Founder";
  const yc = founder.company.batch ? ` (YC ${founder.company.batch})` : "";
  const description = metaDescription(
    founder.summary ?? `${founder.fullName}, ${role} at ${founder.company.name}${yc}. ${founder.company.oneLiner ?? ""}`,
  );
  const canonical = `/founders/${founderId}`;
  return {
    title: `${founder.fullName}, ${role} at ${founder.company.name}${yc} | YC Search`,
    description,
    alternates: { canonical },
    openGraph: { title: `${founder.fullName} – ${founder.company.name}`, description, url: canonical, type: "profile", siteName: "YC Search" },
  };
}

export default async function FounderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { id } = await params;
  const { returnTo } = await searchParams;
  const founderId = Number(id);
  if (!Number.isInteger(founderId) || founderId <= 0) notFound();

  const founder = await loadFounder(founderId);
  if (!founder) notFound();

  const backHref = returnTo && returnTo.startsWith("/") ? returnTo : `/companies/${founder.company.id}`;
  const work = founder.experiences.filter((entry) => entry.kind === "work");
  const education = founder.experiences.filter((entry) => entry.kind === "education");
  const role = founder.currentPosition ?? founder.title ?? "Founder";
  const links = [
    { label: "LinkedIn", url: founder.linkedinUrl },
    { label: "X", url: founder.twitterUrl },
    { label: "GitHub", url: founder.githubUrl },
    { label: "Website", url: founder.personalSiteUrl },
  ].filter((link): link is { label: string; url: string } => Boolean(link.url));

  return (
    <div className="mx-auto min-h-screen w-full max-w-[1100px] space-y-8 px-4 py-6 sm:px-6 lg:px-8">
      <DetailAnalytics kind="founder" id={founderId} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "Person",
          name: founder.fullName,
          jobTitle: role,
          worksFor: { "@type": "Organization", name: founder.company.name, url: founder.company.website ?? undefined },
          sameAs: links.map((link) => link.url),
          mainEntityOfPage: absoluteUrl(`/founders/${founderId}`),
        })}
      />
      <Button asChild type="button" variant="outline" className="rounded-full border-border/60 bg-background/60 backdrop-blur">
        <Link href={backHref}>
          <ArrowLeft className="size-4" />
          Back
        </Link>
      </Button>

      <section className="relative overflow-hidden rounded-3xl border border-border/40 bg-gradient-to-br from-card via-card/70 to-primary/15 p-6 shadow-xl shadow-black/20 sm:p-10">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-32 size-[420px] rounded-full bg-primary/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-start">
          <FounderHeadshot name={founder.fullName} src={founder.headshotUrl} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {!founder.isActive ? (
                <Badge variant="secondary" className="rounded-full">
                  Former founder
                </Badge>
              ) : null}
              {founder.company.batch ? (
                <Badge variant="tinted" className="border" style={badgeStyleFor(`batch:${founder.company.batch}`)}>
                  {founder.company.batch}
                </Badge>
              ) : null}
            </div>
            <h1 className="mt-3 font-[family-name:var(--font-display)] text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl">
              {founder.fullName}
            </h1>
            <p className="mt-3 text-lg text-muted-foreground">
              {role} at{" "}
              <Link href={`/companies/${founder.company.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                {founder.company.name}
              </Link>
            </p>
            {founder.summary ? <p className="mt-4 max-w-2xl leading-relaxed text-foreground/90">{founder.summary}</p> : null}
            {links.length > 0 ? (
              <div className="mt-5 flex flex-wrap gap-2">
                {links.map((link) => (
                  <a
                    key={link.label}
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
          </div>
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          {work.length > 0 || education.length > 0 ? (
            <Card className="border-border/60 bg-card/80">
              <CardHeader>
                <CardTitle className="text-xl">Background</CardTitle>
                <CardDescription>
                  Extracted from their YC bio and launch posts. Hover an entry to see the supporting text.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {work.length > 0 ? <ExperienceList icon="work" title="Experience" entries={work} /> : null}
                {education.length > 0 ? <ExperienceList icon="education" title="Education" entries={education} /> : null}
                {founder.notable.length > 0 ? (
                  <section>
                    <h3 className="text-sm font-semibold text-foreground">Notable</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                      {founder.notable.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {founder.bio ? (
            <Card className="border-border/60 bg-card/80">
              <CardHeader>
                <CardTitle className="text-xl">Bio on Y Combinator</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{founder.bio}</p>
              </CardContent>
            </Card>
          ) : null}

          {founder.launches.length > 0 ? (
            <Card className="border-border/60 bg-card/80">
              <CardHeader>
                <CardTitle className="text-xl">Launches</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {founder.launches.map((launch) => (
                  <a
                    key={`${launch.title}-${launch.publishedAt ?? ""}`}
                    href={launch.url ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-2xl border border-border/50 bg-background/40 p-4 transition hover:border-primary/40"
                  >
                    <p className="font-medium text-foreground">{launch.title}</p>
                    {launch.tagline ? <p className="mt-1 text-sm text-muted-foreground">{launch.tagline}</p> : null}
                    <p className="mt-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">
                      {[launch.publishedAt ? new Date(launch.publishedAt).toLocaleDateString() : null, launch.voteCount != null ? `${launch.voteCount} votes` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </a>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-8">
          <Card className="border-border/60 bg-card/80">
            <CardHeader className="pb-3">
              <CardTitle className="text-xl">Company</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Link href={`/companies/${founder.company.id}`} className="flex items-center gap-3 rounded-2xl border border-border/50 bg-background/40 p-3 transition hover:border-primary/40">
                {founder.company.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={founder.company.logoUrl} alt="" className="size-10 rounded-xl border border-border/60 object-cover" />
                ) : null}
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{founder.company.name}</p>
                  {founder.company.oneLiner ? <p className="line-clamp-2 text-xs text-muted-foreground">{founder.company.oneLiner}</p> : null}
                </div>
              </Link>
              {founder.company.partner ? (
                <div className="flex items-center gap-3">
                  <FounderHeadshot name={founder.company.partner.name} src={founder.company.partner.headshotUrl} size="sm" />
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">YC partner</p>
                    <p className="font-medium text-foreground">{founder.company.partner.name}</p>
                  </div>
                </div>
              ) : null}
              {founder.company.location ? <p className="text-muted-foreground">{founder.company.location}</p> : null}
            </CardContent>
          </Card>

          {founder.cofounders.length > 0 ? (
            <Card className="border-border/60 bg-card/80">
              <CardHeader className="pb-3">
                <CardTitle className="text-xl">Co-founders</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {founder.cofounders.map((cofounder) => (
                  <Link key={cofounder.id} href={`/founders/${cofounder.id}`} className="flex items-center gap-3 rounded-xl p-1 transition hover:bg-background/60">
                    <FounderHeadshot name={cofounder.fullName} src={cofounder.headshotUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{cofounder.fullName}</p>
                      <p className="text-xs text-muted-foreground">
                        {cofounder.title ?? "Founder"}
                        {cofounder.isActive ? "" : " · former"}
                      </p>
                    </div>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {founder.otherCompanies.length > 0 ? (
            <Card className="border-border/60 bg-card/80">
              <CardHeader className="pb-3">
                <CardTitle className="text-xl">Other YC companies</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {founder.otherCompanies.map((other) => (
                  <Link key={other.founderId} href={`/companies/${other.companyId}`} className="block rounded-xl p-2 transition hover:bg-background/60">
                    <span className="font-medium text-foreground">{other.name}</span>
                    <span className="text-muted-foreground"> · {[other.batch, other.title].filter(Boolean).join(" · ")}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {founder.github ? (
            <Card className="border-border/60 bg-card/80">
              <CardHeader className="pb-3">
                <CardTitle className="text-xl">GitHub</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">@{founder.github.username}</p>
                <p>
                  {[founder.github.followers != null ? `${founder.github.followers} followers` : null, founder.github.publicRepos != null ? `${founder.github.publicRepos} repos` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {founder.github.bio ? <p>{founder.github.bio}</p> : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <p className="text-xs text-muted-foreground/70">
        Source: Y Combinator company page.
        {founder.backgroundModel ? ` Background extracted with ${founder.backgroundModel}` : ""}
        {founder.backgroundFetchedAt ? ` on ${new Date(founder.backgroundFetchedAt).toLocaleDateString()}.` : founder.backgroundModel ? "." : ""}
      </p>
    </div>
  );
}

function years(entry: FounderExperience) {
  if (entry.isCurrent) return entry.startYear ? `${entry.startYear} – now` : "Current";
  if (entry.startYear && entry.endYear) return `${entry.startYear} – ${entry.endYear}`;
  return entry.endYear ? String(entry.endYear) : entry.startYear ? String(entry.startYear) : null;
}

function ExperienceList({ icon, title, entries }: { icon: "work" | "education"; title: string; entries: FounderExperience[] }) {
  const Icon = icon === "work" ? Briefcase : GraduationCap;
  return (
    <section>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Icon className="size-4 text-muted-foreground" />
        {title}
      </h3>
      <ol className="mt-3 space-y-3 border-l border-border/60 pl-4">
        {entries.map((entry, index) => (
          <li key={`${entry.organization}-${entry.role ?? ""}-${index}`} title={entry.evidenceQuote ? `“${entry.evidenceQuote}” (${entry.evidenceSource})` : undefined}>
            <p className="text-sm">
              <span className="font-medium text-foreground">{entry.organization}</span>
              {entry.role ? <span className="text-muted-foreground"> · {entry.role}</span> : null}
              {entry.field ? <span className="text-muted-foreground">, {entry.field}</span> : null}
            </p>
            {years(entry) ? <p className="text-xs text-muted-foreground/80">{years(entry)}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
