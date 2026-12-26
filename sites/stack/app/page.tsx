import type { Metadata } from "next";
import Link from "next/link";

import { pickGap, pickRaces, weekNumber } from "../../../lib/stack/explore";
import { isAnyone, type Params } from "../../../lib/stack/finder";
import { ANYONE, peersOf } from "../../../lib/stack/peers";
import { slotFor } from "../../../lib/stack/slots";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { validCohort, type VendorRow } from "../../../lib/stack/queries";
import { getCohorts, getGenerations, getGroupTotals, getMostDocumented, getRecentlyAdded, getSwitches, getUsualStack, getVendors, getYoungDocumented } from "../cached";
import { CLIENTS, MCP_URL, QUESTIONS } from "../agent/clients";
import { Cohorts } from "../components/cohorts";
import { ConnectAgent } from "../components/connect-agent";
import { CompanyFeed, type FeedRow } from "../components/company-feed";
import { GapList } from "../components/generation-gap";
import { JsonLd, siteData } from "../components/json-ld";
import { Logo } from "../components/logo";
import { groupAnchor, Rail } from "../components/rail";
import { SwitchList } from "../components/switch-list";
import { jobHref, setsApart, StackBoard } from "../components/stack-board";
import { Matchup } from "../components/matchup";
import { PeerPicker } from "../components/peer-picker";
import { BRAND, SITE_URL } from "../brand";
import { companyHref, hostOf, plural, vendorHref, withCohort } from "../links";
import { groupOf } from "../request";

export const dynamic = "force-dynamic";
// Cohort views are filters of this page, not pages of their own.
export const metadata: Metadata = { alternates: { canonical: "/" } };
const SHOWN = 5;
const FEED = 8;
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Home({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const cohort = validCohort(params.cohort), group = groupOf(params);
  // The explore sections describe every company, so a cohort view keeps to the category sheet.
  const exploring = cohort === "all";
  const [cohorts, vendors, documented, explore] = await Promise.all([getCohorts(), getVendors(cohort), exploring ? [] : getMostDocumented(cohort, 12),
    exploring ? Promise.all([getGenerations(), getYoungDocumented(FEED), getRecentlyAdded(FEED), getSwitches(), getUsualStack(ANYONE), getUsualStack(group), getGroupTotals(group)]) : null]);
  const byCategory = new Map<string, VendorRow[]>();
  for (const vendor of vendors) byCategory.set(vendor.category, [...(byCategory.get(vendor.category) ?? []), vendor]);
  const groups = [...new Set(STACK_CATEGORIES.map((category) => category.group))];
  const selected = cohorts.find((item) => item.id === cohort);
  const total = selected?.companies ?? 0;
  const heading = selected?.kind === "sector" ? `What ${selected.label} companies use` : selected?.kind === "tool" ? `What ${selected.label} use` : BRAND.tagline;
  // The lists follow the chosen group; the matchups above them are over every company.
  const chosen = explore && !isAnyone(group) ? new Map(explore[5].map((slot) => [slot.category as string, slot])) : null;
  const listed = (id: string) => chosen ? { rows: chosen.get(id)?.tools ?? [], count: chosen.get(id)?.known ?? 0 } : { rows: byCategory.get(id) ?? [], count: byCategory.get(id)?.length ?? 0 };
  const listHref = (id: string) => chosen ? jobHref(id, group) : withCohort(`/category/${id}`, cohort);
  const part = (category: (typeof STACK_CATEGORIES)[number]) => {
    const { rows, count } = listed(category.id);
    return (
      <div key={category.id} className="part">
        <h3><Link href={listHref(category.id)}>{category.label}</Link></h3>
        <ol>
          {rows.slice(0, SHOWN).map((vendor) => (
            <li key={vendor.id}>
              <Link href={vendorHref(vendor)}>
                <span className="bar" style={{ width: `${(vendor.companies / rows[0].companies) * 100}%` }} aria-hidden="true" />
                <Logo domain={vendor.domain} tool={vendor.name} /><span className="name">{vendor.name}</span>
                <span className="count">{vendor.companies.toLocaleString("en-US")}</span>
              </Link>
            </li>
          ))}
        </ol>
        {count > SHOWN ? <Link className="more" href={listHref(category.id)}>All {count}</Link> : null}
      </div>
    );
  };
  const sheet = (
    <>
      {exploring ? null : <Cohorts cohorts={cohorts} current={cohort} path="/" />}
      <nav className="jump" aria-label="Category groups">
        {groups.filter((area) => STACK_CATEGORIES.some((category) => category.group === area && listed(category.id).count)).map((area) => <a key={area} href={`#${groupAnchor(area)}`}>{area}</a>)}
      </nav>
      <div className="browse">
        <Rail counts={new Map(STACK_CATEGORIES.flatMap(({ id }) => listed(id).count ? [[id, listed(id).count]] : []))} cohort={cohort} />
        <div>
          {groups.map((area) => {
            const categories = STACK_CATEGORIES.filter((category) => category.group === area && listed(category.id).count);
            return categories.length ? (
              <section key={area} className="group" id={groupAnchor(area)}>
                <h2>{area}</h2>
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

  const [generations, young, added, switches, everyone, stack, totals] = explore;
  const gap = pickGap(generations);
  const races = pickRaces(byCategory, weekNumber(), 4).flatMap((id) => { const [a, b] = byCategory.get(id)!; return a && b ? [[a, b] as [VendorRow, VendorRow]] : []; });
  const apart = isAnyone(group) ? [] : setsApart(stack, everyone);
  const known = peersOf(group), who = known?.who ?? `${cohorts.find((item) => item.id === (group.sector || group.list))?.label ?? "these"} companies`;
  const feedRow = (note: (row: (typeof young)[number]) => string) => (row: (typeof young)[number]): FeedRow =>
    ({ id: row.id, name: row.name, slug: row.slug, website: row.website, vendors: row.vendors, tools: row.tools, note: note(row) });
  const feed = [
    { id: "founded", label: `Founded since ${generations.youngFrom + 1}`, rows: young.map(feedRow((row) => `Founded ${row.year}`)) },
    { id: "added", label: "Just added", rows: added.map(feedRow((row) => `Added ${day.format(new Date(row.added))}`)) },
  ];
  const hasFeed = feed.some((tab) => tab.rows.length);

  return (
    <>
      <JsonLd data={siteData({ name: BRAND.name, url: SITE_URL, description: BRAND.description })} />
      <section className="opening">
        <div className="headline">
          <div>
            <h1>{isAnyone(group) ? BRAND.tagline : `What ${who} run`}</h1>
            <p>Built from subprocessor lists, customer stories, vendors’ customer pages and companies’ own posts.</p>
          </div>
          <dl className="stats">
            {([["companies", totals.companies], ["tools", totals.tools], ["categories", stack.length], ["sourced links", totals.links]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value.toLocaleString("en-US")}</dd></div>)}
          </dl>
        </div>
        <PeerPicker group={group} cohorts={cohorts} href={(params) => (params.size ? `/?${params}` : "/")} />
      </section>
      {apart.length ? (
        <section className="apart" aria-label={`What sets ${who} apart`}>
          <h2>What sets them apart</h2>
          <ul>{apart.map((tool) => <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span><strong>{tool.name}</strong><small>{tool.lift.toFixed(1)}× as common</small></span></Link></li>)}</ul>
        </section>
      ) : null}
      {stack.length ? <StackBoard stack={stack} group={group} /> : <p className="empty">Too little is known about this group. Pick a wider one.</p>}
      <p className="board-next"><Link className="button" href="/my-stack">Compare yours</Link> <span>Tap the tools you use and see whose stack comes closest.</span></p>

      <section className="block" id="agents">
        <div className="block-head"><h2>Ask from your own agent</h2><Link className="more" href="/agents">API and details</Link></div>
        <p className="lede">Connect this data to the assistant you already use, free and without a key. Then ask it things like “{QUESTIONS[0]}”</p>
        <ConnectAgent clients={CLIENTS} address={MCP_URL} />
      </section>

      {races.length ? (
        <section className="block" id="races">
          <div className="block-head"><h2>Close calls</h2><Link className="more" href="/versus">All matchups</Link></div>
          <p className="lede">Two tools, one job, and companies on record split between them.</p>
          <div className="matchups">{races.map((pair) => <Matchup key={pair[0].id} tools={pair} label={slotFor(pair[0].category) ? undefined : STACK_CATEGORIES.find((category) => category.id === pair[0].category)?.label} />)}</div>
        </section>
      ) : null}

      {switches.length ? (
        <section className="block" id="switched">
          <div className="block-head"><h2>Who switched</h2><Link className="more" href="/switches">All {switches.length.toLocaleString("en-US")} switches</Link></div>
          <p className="lede">Companies whose published vendor list dropped one tool and added another for the same job.</p>
          <SwitchList rows={switches.slice(0, 3)} />
        </section>
      ) : null}

      {hasFeed ? (
        <section className="block" id="new">
          <h2>Young stacks worth a look</h2>
          <p className="lede">New companies with the most tools on record.</p>
          <CompanyFeed tabs={feed} />
        </section>
      ) : null}

      {gap ? (
        <section className="block" id="generations">
          <h2>The generation gap</h2>
          <p className="lede">Share of companies naming each tool. The further apart the dots, the more a tool belongs to one generation.</p>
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

      <section className="block" id="categories">
        <h2>The leaders, category by category</h2>
        <p className="lede">The {SHOWN} most used tools in each, by {isAnyone(group) ? "companies on record" : `${who} on record`}.</p>
        {sheet}
      </section>
    </>
  );
}
