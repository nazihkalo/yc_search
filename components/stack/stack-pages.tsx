import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CategoryIcon } from "../category-icon";
import { VendorLogo } from "../vendor-logo";
import { facetHref } from "../../lib/directory";
import { absoluteUrl, jsonLd, metaDescription } from "../../lib/site";
import { CATEGORY_GROUPS, TOOL_CATEGORIES } from "../../lib/vendor-categories";
import {
  MIN_STACK_COMPANIES,
  type StackSummary,
  type StackVendor,
  findStackCategory,
  getStack,
  share,
  stackCategoryHref,
  stackCategoryHrefForKey,
} from "../../lib/yc-stack";

const fmt = (n: number) => n.toLocaleString("en-US");

function Method({ stack }: { stack: StackSummary }) {
  return (
    <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
      How this is measured: each count is the number of YC companies whose own trust, privacy or subprocessor page names
      the tool. {fmt(stack.companies)} of {fmt(stack.ycCompanies)} YC companies publish such a list, so every share is
      out of those {fmt(stack.companies)}. These pages list vendors that handle customer data, so a tool a company uses
      only internally may be missing. Tools named by fewer than {MIN_STACK_COMPANIES} YC companies are left out. Checked
      nightly.
    </p>
  );
}

function Breadcrumb({ category }: { category?: string }) {
  return (
    <nav className="text-sm text-muted-foreground" aria-label="Breadcrumb">
      <Link href="/" className="hover:text-foreground">YC Search</Link>
      {category ? (
        <>
          {" / "}
          <Link href="/stack" className="hover:text-foreground">YC tech stack</Link>
        </>
      ) : null}
    </nav>
  );
}

function VendorTable({
  vendors,
  stack,
  showCategory,
  showSamples,
}: {
  vendors: StackVendor[];
  stack: StackSummary;
  showCategory?: boolean;
  showSamples?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card/70">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border/60 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-medium">#</th>
            <th className="px-4 py-3 font-medium">Tool</th>
            {showCategory ? <th className="px-4 py-3 font-medium">Category</th> : null}
            <th className="px-4 py-3 text-right font-medium">YC companies</th>
            <th className="px-4 py-3 text-right font-medium">Share</th>
            {stack.recentLabel ? (
              <th className="px-4 py-3 text-right font-medium">{stack.recentLabel} batches</th>
            ) : null}
            {showSamples ? <th className="px-4 py-3 font-medium">Used by, for example</th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {vendors.map((vendor, index) => (
            <tr key={vendor.id} className="align-top">
              <td className="px-4 py-3 text-muted-foreground">{index + 1}</td>
              <td className="px-4 py-3">
                <Link href={`/vendors/${vendor.id}`} className="flex items-center gap-2.5 font-medium text-foreground hover:text-primary">
                  <VendorLogo name={vendor.name} domain={vendor.domain} size="xs" />
                  {vendor.name}
                </Link>
              </td>
              {showCategory ? (
                <td className="px-4 py-3">
                  <Link href={stackCategoryHrefForKey(vendor.category)} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
                    <CategoryIcon category={vendor.category} className="size-4 shrink-0" />
                    {stack.categories.find((category) => category.key === vendor.category)?.label ?? vendor.category}
                  </Link>
                </td>
              ) : null}
              <td className="px-4 py-3 text-right tabular-nums">{fmt(vendor.count)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{share(vendor.count, stack.companies)}</td>
              {stack.recentLabel ? (
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                  {share(vendor.recentCount, stack.recentCompanies)}
                </td>
              ) : null}
              {showSamples ? (
                <td className="px-4 py-3 text-muted-foreground">
                  {vendor.samples.slice(0, 4).map((company, i) => (
                    <span key={company.id}>
                      {i > 0 ? ", " : ""}
                      <Link href={`/companies/${company.id}`} className="hover:text-foreground">
                        {company.name}
                      </Link>
                      {company.batch ? (
                        <Link href={facetHref("batch", company.batch)} className="text-xs hover:text-foreground">
                          {" "}({company.batch})
                        </Link>
                      ) : null}
                    </span>
                  ))}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Amazon Web Services for cloud providers, OpenAI for AI model providers, …" */
function typicalStack(stack: StackSummary) {
  return stack.categories
    .filter((category) => category.key !== "other" && category.vendors.length > 0)
    .slice(0, 8)
    .map((category) => `${category.vendors[0].name} for ${lowerLabel(category.label)}`);
}

/** "Cloud Platforms" reads "cloud platforms" mid-sentence; "LLMs", "DevOps" and "CRM" keep their capitals. */
function lowerLabel(label: string) {
  return label.replace(/\b[A-Z][a-z]+\b/g, (word) => word.toLowerCase()).replace(/ & /g, " and ");
}

/** Widely used tools named far more often in recent batches than overall. */
function risers(stack: StackSummary) {
  if (!stack.recentLabel || stack.recentCompanies < 50) return [];
  return stack.top
    .concat(stack.categories.flatMap((category) => category.vendors))
    .filter((vendor, index, all) => all.findIndex((other) => other.id === vendor.id) === index)
    .filter((vendor) => vendor.count >= 50)
    .map((vendor) => ({
      vendor,
      recent: vendor.recentCount / stack.recentCompanies,
      overall: vendor.count / stack.companies,
    }))
    .filter((row) => row.recent >= row.overall * 1.25 && row.recent - row.overall >= 0.03)
    .sort((a, b) => b.recent - b.overall - (a.recent - a.overall))
    .slice(0, 4);
}

const INDEX_TITLE = "What tech stack do YC startups use?";

export async function stackIndexMetadata(): Promise<Metadata> {
  const stack = await getStack();
  const top = stack.top.slice(0, 5).map((vendor) => vendor.name).join(", ");
  const description = metaDescription(
    `The tools Y Combinator startups use, from ${fmt(stack.companies)} YC companies' own vendor lists: ${top} and more, by category and batch.`,
  );
  return {
    title: `YC tech stack: the tools Y Combinator startups use (${fmt(stack.companies)} companies) | YC Search`,
    description,
    alternates: { canonical: "/stack" },
    openGraph: { title: INDEX_TITLE, description, url: "/stack", type: "website", siteName: "YC Search" },
  };
}

export async function StackIndex() {
  const stack = await getStack();
  if (stack.companies === 0) notFound();
  const picks = typicalStack(stack);
  const rising = risers(stack);

  return (
    <main className="mx-auto w-full max-w-[1100px] space-y-10 px-4 py-8 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: INDEX_TITLE,
          url: absoluteUrl("/stack"),
          mainEntity: {
            "@type": "ItemList",
            name: "Most used tools among Y Combinator startups",
            numberOfItems: stack.top.length,
            itemListElement: stack.top.map((vendor, index) => ({
              "@type": "ListItem",
              position: index + 1,
              url: absoluteUrl(`/vendors/${vendor.id}`),
              name: vendor.name,
            })),
          },
        })}
      />
      <Breadcrumb />

      <header className="space-y-4">
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-foreground sm:text-5xl">
          {INDEX_TITLE}
        </h1>
        <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground">
          Across the {fmt(stack.companies)} Y Combinator companies that publish a vendor or subprocessor list, the most
          common tools are{" "}
          {stack.top.slice(0, 6).map((vendor, index, list) => (
            <span key={vendor.id}>
              {index > 0 ? (index === list.length - 1 ? " and " : ", ") : ""}
              <Link href={`/vendors/${vendor.id}`} className="text-foreground underline-offset-4 hover:underline">
                {vendor.name}
              </Link>{" "}
              ({share(vendor.count, stack.companies)})
            </span>
          ))}
          . The most common pick in each category: {picks.join(", ")}.
          {rising.length > 0 ? (
            <>
              {" "}In the {stack.recentLabel} batches, the biggest gains are{" "}
              {rising.map((row, index, list) => (
                <span key={row.vendor.id}>
                  {index > 0 ? (index === list.length - 1 ? " and " : ", ") : ""}
                  {row.vendor.name} ({share(row.vendor.recentCount, stack.recentCompanies)}, against{" "}
                  {share(row.vendor.count, stack.companies)} overall)
                </span>
              ))}
              .
            </>
          ) : null}
        </p>
        <Method stack={stack} />
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-foreground">The {stack.top.length} most used tools</h2>
        <VendorTable vendors={stack.top} stack={stack} showCategory />
      </section>

      <section className="space-y-6">
        <h2 className="text-xl font-semibold text-foreground">By category</h2>
        {CATEGORY_GROUPS.map((group) => ({ group, categories: stack.categories.filter((category) => category.group === group) }))
          .filter(({ categories }) => categories.length > 0)
          .map(({ group, categories }) => (
            <div key={group} className="space-y-3">
              <h3 className="font-semibold text-muted-foreground">{group}</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {categories.map((category) => (
                  <li key={category.key} className="rounded-2xl border border-border/60 bg-card/70 p-4">
                    <Link href={stackCategoryHref(category)} className="flex items-center gap-2 font-semibold text-foreground hover:text-primary">
                      <CategoryIcon category={category.key} className="size-[18px] shrink-0 text-muted-foreground" />
                      {category.label}
                    </Link>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {fmt(category.companies)} YC {category.companies === 1 ? "company names" : "companies name"} one
                    </p>
                    <ol className="mt-3 space-y-1.5 text-sm">
                      {category.vendors.slice(0, 5).map((vendor) => (
                        <li key={vendor.id} className="flex items-center justify-between gap-3">
                          <Link href={`/vendors/${vendor.id}`} className="flex min-w-0 items-center gap-2 text-muted-foreground hover:text-foreground">
                            <VendorLogo name={vendor.name} domain={vendor.domain} size="xs" />
                            {vendor.name}
                          </Link>
                          <span className="tabular-nums text-muted-foreground">{fmt(vendor.count)}</span>
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </section>
    </main>
  );
}

/** A category no listed tool sits in yet has no page of its own, but its address may already be linked. */
function missingCategory(slug: string): never {
  if (TOOL_CATEGORIES.some((category) => category.slug === slug)) redirect("/stack");
  notFound();
}

function categoryTitle(label: string) {
  return `${label} used by YC startups`;
}

export async function stackCategoryMetadata(slug: string): Promise<Metadata> {
  const found = await findStackCategory(slug);
  // Thrown here, before the page streams, so a missing category answers 404 rather than 200.
  if (!found) missingCategory(slug);
  const { stack, category } = found;
  const leaders = category.vendors.slice(0, 3).map((vendor) => `${vendor.name} (${fmt(vendor.count)})`).join(", ");
  const description = metaDescription(
    `Which ${lowerLabel(category.label)} Y Combinator startups use, from ${fmt(stack.companies)} YC companies' own vendor lists: ${leaders}.`,
  );
  const canonical = stackCategoryHref(category);
  return {
    title: `${categoryTitle(category.label)} (${fmt(category.companies)} companies) | YC Search`,
    description,
    alternates: { canonical },
    openGraph: { title: categoryTitle(category.label), description, url: canonical, type: "website", siteName: "YC Search" },
  };
}

export async function StackCategoryPage({ slug }: { slug: string }) {
  const found = await findStackCategory(slug);
  if (!found) missingCategory(slug);
  const { stack, category } = found;
  const [first, second, third] = category.vendors;
  const recentLeader = [...category.vendors].sort((a, b) => b.recentCount - a.recentCount)[0];
  const others = stack.categories.filter((other) => other.key !== category.key);

  return (
    <main className="mx-auto w-full max-w-[1100px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: categoryTitle(category.label),
          url: absoluteUrl(stackCategoryHref(category)),
          isPartOf: { "@type": "CollectionPage", name: INDEX_TITLE, url: absoluteUrl("/stack") },
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: category.vendors.length,
            itemListElement: category.vendors.map((vendor, index) => ({
              "@type": "ListItem",
              position: index + 1,
              url: absoluteUrl(`/vendors/${vendor.id}`),
              name: vendor.name,
            })),
          },
        })}
      />
      <Breadcrumb category={category.label} />

      <header className="space-y-4">
        <CategoryIcon category={category.key} className="size-9 text-muted-foreground" />
        <h1 className="font-[family-name:var(--font-display)] text-4xl tracking-tight text-foreground sm:text-5xl">
          {categoryTitle(category.label)}
        </h1>
        <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground">
          {first ? (
            <>
              <Link href={`/vendors/${first.id}`} className="text-foreground underline-offset-4 hover:underline">
                {first.name}
              </Link>{" "}
              is the most common: {fmt(first.count)} of the {fmt(stack.companies)} YC companies with a public vendor list
              name it ({share(first.count, stack.companies)}).
            </>
          ) : null}
          {second ? (
            <>
              {" "}Next {third ? "are" : "is"} {second.name} ({fmt(second.count)})
              {third ? <> and {third.name} ({fmt(third.count)})</> : null}.
            </>
          ) : null}
          {stack.recentLabel && recentLeader && first && recentLeader.id !== first.id && recentLeader.recentCount > 0 ? (
            <>
              {" "}In the {stack.recentLabel} batches, {recentLeader.name} leads with{" "}
              {share(recentLeader.recentCount, stack.recentCompanies)} of companies.
            </>
          ) : null}{" "}
          In all, {fmt(category.companies)} YC companies name at least one of these {fmt(category.vendors.length)} tools.
        </p>
        <Method stack={stack} />
      </header>

      <VendorTable vendors={category.vendors} stack={stack} showSamples />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Other parts of the YC stack</h2>
        <div className="flex flex-wrap gap-2">
          {others.map((other) => (
            <Link
              key={other.key}
              href={stackCategoryHref(other)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-3 py-1 text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground"
            >
              <CategoryIcon category={other.key} className="size-3.5" />
              {other.label}
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
