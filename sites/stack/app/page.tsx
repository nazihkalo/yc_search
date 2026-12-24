import type { Metadata } from "next";
import Link from "next/link";

import { pickGap, pickRaces, weekNumber } from "../../../lib/stack/explore";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { validCohort, type VendorRow } from "../../../lib/stack/queries";
import { getCohorts, getCoverage, getGenerations, getMostDocumented, getRecentlyAdded, getSwitches, getVendors, getYoungDocumented } from "../cached";
import { Cohorts } from "../components/cohorts";
import { CompanyFeed, type FeedRow } from "../components/company-feed";
import { GapList } from "../components/generation-gap";
import { JsonLd, siteData } from "../components/json-ld";
import { Logo } from "../components/logo";
import { groupAnchor, Rail } from "../components/rail";
import { SearchBox } from "../components/search-box";
import { BRAND, SITE_URL } from "../brand";
import { companyHref, hostOf, plural, vendorHref, withCohort } from "../links";

export const dynamic = "force-dynamic";
// Cohort views are filters of this page, not pages of their own.
export const metadata: Metadata = { alternates: { canonical: "/" } };
const SHOWN = 5;
const DEEPEST = 10;
const FEED = 8;
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Home({ searchParams }: { searchParams: Promise<{ cohort?: string }> }) {
  const cohort = validCohort((await searchParams).cohort);
  // The explore sections describe every company, so a cohort view keeps to the category sheet.
  const exploring = cohort === "all";
  const [cohorts, vendors, documented, explore] = await Promise.all([getCohorts(), getVendors(cohort), getMostDocumented(cohort, exploring ? DEEPEST : 12),
    exploring ? Promise.all([getGenerations(), getYoungDocumented(FEED), getRecentlyAdded(FEED), getCoverage(), getSwitches()]) : null]);
  const byCategory = new Map<string, VendorRow[]>();
  for (const vendor of vendors) byCategory.set(vendor.category, [...(byCategory.get(vendor.category) ?? []), vendor]);
  const groups = [...new Set(STACK_CATEGORIES.map((category) => category.group))];
  const selected = cohorts.find((item) => item.id === cohort);
  const total = selected?.companies ?? 0;
  const heading = selected?.kind === "sector" ? `What ${selected.label} companies use` : selected?.kind === "tool" ? `What ${selected.label} use` : BRAND.tagline;
  const part = (category: (typeof STACK_CATEGORIES)[number]) => {
    const rows = byCategory.get(category.id)!;
    return (
      <div key={category.id} className="part">
        <h3><Link href={withCohort(`/category/${category.id}`, cohort)}>{category.label}</Link></h3>
        <ol>
          {rows.slice(0, SHOWN).map((vendor) => (
            <li key={vendor.id}>
              <Link href={vendorHref(vendor)}>
                <span className="bar" style={{ width: `${(vendor.companies / rows[0].companies) * 100}%` }} aria-hidden="true" />
                <Logo domain={vendor.domain} /><span className="name">{vendor.name}</span>
                <span className="count">{vendor.companies.toLocaleString("en-US")}</span>
              </Link>
            </li>
          ))}
        </ol>
        {rows.length > SHOWN ? <Link className="more" href={withCohort(`/category/${category.id}`, cohort)}>All {rows.length}</Link> : null}
      </div>
    );
  };
  const sheet = (
    <>
      <Cohorts cohorts={cohorts} current={cohort} path="/" />
      <nav className="jump" aria-label="Category groups">
        {groups.filter((group) => STACK_CATEGORIES.some((category) => category.group === group && byCategory.has(category.id))).map((group) => <a key={group} href={`#${groupAnchor(group)}`}>{group}</a>)}
      </nav>
      <div className="browse">
        <Rail counts={new Map([...byCategory].map(([id, rows]) => [id, rows.length]))} cohort={cohort} />
        <div>
          {groups.map((group) => {
            const categories = STACK_CATEGORIES.filter((category) => category.group === group && byCategory.has(category.id));
            return categories.length ? (
              <section key={group} className="group" id={groupAnchor(group)}>
                <h2>{group}</h2>
                <div className="sheet">{categories.map(part)}</div>
              </section>
            ) : null;
          })}
          {!exploring && documented.length ? (
            <section className="group">
              <h2>Most documented stacks</h2>
              <ul className="companies">
                {documented.map((company) => (
                  <li key={company.id}><Link href={companyHref(company)}><Logo domain={hostOf(company.website)} size={24} /><span className="name">{company.name}</span><span className="count">{plural(company.vendors, "tool")}</span></Link></li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );

  if (!explore) {
    return (
      <>
        <JsonLd data={siteData({ name: BRAND.name, url: SITE_URL, description: BRAND.description })} />
        <section className="intro">
          <h1>{heading}</h1>
          <p>{plural(total, "company", "companies")} and {plural(vendors.length, "tool")}. Sources are subprocessor lists, customer stories, vendors’ customer pages and companies’ own posts.</p>
        </section>
        {sheet}
      </>
    );
  }

  const [generations, young, added, coverage, switches] = explore;
  const gap = pickGap(generations);
  const races = pickRaces(byCategory, weekNumber()).map((id) => STACK_CATEGORIES.find((category) => category.id === id)!);
  const feedRow = (note: (row: (typeof young)[number]) => string) => (row: (typeof young)[number]): FeedRow =>
    ({ id: row.id, name: row.name, slug: row.slug, website: row.website, vendors: row.vendors, tools: row.tools, note: note(row) });
  const feed = [
    { id: "founded", label: `Founded since ${generations.youngFrom + 1}`, rows: young.map(feedRow((row) => `Founded ${row.year}`)) },
    { id: "added", label: "Just added", rows: added.map(feedRow((row) => `Added ${day.format(new Date(row.added))}`)) },
  ];
  const hasFeed = feed.some((tab) => tab.rows.length);
  const categoryCount = byCategory.size;

  return (
    <>
      <JsonLd data={siteData({ name: BRAND.name, url: SITE_URL, description: BRAND.description })} />
      <section className="hero">
        <div>
          <h1>{heading}</h1>
          <p>Built from subprocessor lists, customer stories, vendors’ customer pages and companies’ own posts. Search a company to see its stack, or a tool to see who uses it.</p>
          <SearchBox />
        </div>
        <dl className="stats">
          <div><dt>companies</dt><dd>{total.toLocaleString("en-US")}</dd></div>
          <div><dt>tools</dt><dd>{vendors.length.toLocaleString("en-US")}</dd></div>
          <div><dt>sourced links</dt><dd>{coverage.totals.edges.toLocaleString("en-US")}</dd></div>
        </dl>
      </section>
      <nav className="ways asks" aria-label="Questions to answer">
        <Link href="/shortlist"><strong>What should we use?</strong><span>The tools companies like yours pick, by sector and age</span></Link>
        <Link href="/versus"><strong>This tool or that one?</strong><span>Who uses each, side by side</span></Link>
        <Link href="/find"><strong>Who uses both?</strong><span>Companies by the tools they use, to share or download</span></Link>
        <Link href="/my-stack"><strong>How does our stack compare?</strong><span>The closest companies, and what they use that you don’t</span></Link>
        {switches.length ? <Link href="/switches"><strong>Who changed tools?</strong><span>What companies dropped and added on their vendor lists</span></Link> : null}
      </nav>
      <nav className="ways" aria-label="Ways to explore">
        {gap ? <a href="#generations"><strong>Generation gap</strong><span>What young companies use that older ones don’t</span></a> : null}
        {hasFeed ? <a href="#new"><strong>New and well documented</strong><span>Young companies and fresh additions with deep stacks</span></a> : null}
        <a href="#categories"><strong>Categories</strong><span>Who leads in each of {categoryCount} categories</span></a>
        {documented.length ? <a href="#deepest"><strong>Deepest stacks</strong><span>The companies we know the most about</span></a> : null}
        <Link href="/compare"><strong>Compare companies</strong><span>Up to four companies’ stacks side by side</span></Link>
      </nav>

      {gap ? (
        <section className="block" id="generations">
          <h2>The generation gap</h2>
          <p className="lede">Share of companies naming each tool, split by when the company was founded. The further apart the dots, the more a tool belongs to one generation.</p>
          <p className="gap-key">
            <span><i className="young" />Founded {generations.youngFrom} or later ({plural(generations.young, "company", "companies")})</span>
            <span><i className="old" />Founded before {generations.oldUntil + 1} ({plural(generations.old, "company", "companies")})</span>
          </p>
          <div className="gap">
            {gap.young.length ? <GapList title="Favoured by young companies" rows={gap.young} max={gap.max} young={generations.young} old={generations.old} /> : null}
            {gap.old.length ? <GapList title="Favoured by older companies" rows={gap.old} max={gap.max} young={generations.young} old={generations.old} /> : null}
          </div>
          <p className="caveat">Founding year is known for {generations.dated.toLocaleString("en-US")} of {total.toLocaleString("en-US")} companies. Evidence is thinner for older companies, so compare tools with each other rather than reading a share as market share.</p>
        </section>
      ) : null}

      {hasFeed ? (
        <section className="block" id="new">
          <h2>New and well documented</h2>
          <p className="lede">Companies with the most tools on record, either founded recently or added to the directory in the last two weeks.</p>
          <CompanyFeed tabs={feed} />
        </section>
      ) : null}

      {races.length ? (
        <section className="block" id="races">
          <div className="block-head"><h2>Category races</h2><a className="more" href="#categories">All {categoryCount} categories</a></div>
          <p className="lede">The closest contests, changed each week. Counts are companies with public evidence of using the tool.</p>
          <div className="sheet">{races.map(part)}</div>
        </section>
      ) : null}

      {documented.length ? (
        <section className="block" id="deepest">
          <h2>Deepest stacks</h2>
          <p className="lede">The companies with the most tools on record, and how many categories those tools span.</p>
          <ol className="deep">
            {documented.map((company, i) => (
              <li key={company.id}>
                <Link href={companyHref(company)}>
                  <span className="deep-rank">{i + 1}</span><Logo domain={hostOf(company.website)} size={24} /><span className="name">{company.name}</span>
                  <span className="deep-bar" aria-hidden="true"><span className="bar" style={{ width: `${(company.vendors / documented[0].vendors) * 100}%` }} /></span>
                  <span className="count"><strong>{company.vendors}</strong> tools · {plural(company.categories, "category", "categories")}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section className="block" id="categories">
        <h2>All categories</h2>
        <p className="lede">The leading tools in every category. Pick a list or a sector to see what that group of companies uses.</p>
        {sheet}
      </section>
    </>
  );
}
