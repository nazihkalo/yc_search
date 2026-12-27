import { Equal } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache, Fragment } from "react";

import { monthLabel } from "../../../../../lib/stack/freshness";
import { pickPairs } from "../../../../../lib/stack/pairing";
import { categoryById, getPairing } from "../../../../../lib/stack/queries";
import { getToolsByToken, type ToolProfile } from "../../../../../lib/stack/tool-queries";
import { slotFor, SLOTS } from "../../../../../lib/stack/slots";
import { verdicts } from "../../../../../lib/stack/verdict";
import { SITE_URL } from "../../../brand";
import { measuresFor, sharedUnit, startingNeed } from "../../../../../lib/stack/pricing/compare";
import { headline, sharedMetrics } from "../../../../../lib/stack/pricing/estimate";
import { metricById } from "../../../../../lib/stack/pricing/metrics";
import { getCatalog, getKeptRates, getPairingBase, getPricing, getReach, getSwitches, getToolComparison, getToolMap } from "../../../cached";
import { CompareTabs } from "../../../components/compare-tabs";
import { JsonLd, breadcrumbData } from "../../../components/json-ld";
import { Logo } from "../../../components/logo";
import { Matchup, Split } from "../../../components/matchup";
import { keptShare } from "../../../components/kept";
import { PriceBoard } from "../../../components/price-board";
import { boardTool, StartsAt, UnitPrices } from "../../../components/pricing";
import { RivalList } from "../../../components/rivals";
import { SwitchList } from "../../../components/switch-list";
import { VersusPicker } from "../../../components/versus-picker";
import { companyHref, findHref, idFromToken, inOrder, plural, vendorHref, vendorToken, versusHref } from "../../../links";
import { VERSUS_MIN_COMPANIES } from "../../../sitemap";

export const dynamic = "force-dynamic";
const MAX = 4;
type Row = Awaited<ReturnType<typeof getCatalog>>[number];
type Props = { params: Promise<{ tools?: string[] }> };

const load = cache(async (path: string) => {
  const tokens = path ? path.split("/").slice(0, MAX) : [];
  const tools = await getToolsByToken(tokens, idFromToken);
  // An unknown name, a name given twice or an old address: go on with the tools that are left, or say there is no such page.
  if (tokens.length && !tools.length) return null;
  if (tools.map(vendorToken).join("/") !== path) permanentRedirect(versusHref(tools));
  return tools;
});
const pathOf = async (params: Props["params"]) => ((await params).tools ?? []).map(decodeURIComponent).join("/");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tools = await load(await pathOf(params));
  if (!tools) return {};
  if (tools.length < 2) return { title: "Compare tools", description: "Put up to four tools side by side: which companies use each, how young they are, and what they run beside it.", alternates: { canonical: "/versus" }, robots: tools.length ? { index: false } : undefined };
  const names = tools.map((tool) => tool.name), catalog = await getCatalog();
  // Two well-documented tools for the same job are worth finding in a search engine; any other mix is for the person who made it.
  const worthy = tools.length === 2 && tools[0].category !== null && tools[0].category === tools[1].category && tools.every((tool) => (catalog.find((item) => item.id === tool.id)?.companies ?? 0) >= VERSUS_MIN_COMPANIES);
  return { title: `${names.join(" vs ")}: which companies use each`, description: `Which companies use ${names.join(" and ")}, how young they are and what they do, with a public source for every one.`,
    alternates: { canonical: versusHref(inOrder(tools)) }, robots: worthy ? undefined : { index: false } };
}

const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : null);

export default async function VersusPage({ params }: Props) {
  const tools = await load(await pathOf(params));
  if (!tools) notFound();
  const ids = tools.map((tool) => tool.id);
  const [comparison, catalog, reach, base, pairings, switches, prices, { rivals: apart }, rates] = await Promise.all([ids.length ? getToolComparison(ids) : null, getCatalog(), getReach(ids), getPairingBase(), Promise.all(ids.map((id) => getPairing(id))), getSwitches(), tools.length > 1 ? getPricing(ids) : [], getToolMap(), getKeptRates()]);
  const category = tools.length && tools.every((tool) => tool.category === tools[0].category) && tools[0].category ? categoryById(tools[0].category) : null;
  const rivals = tools.length && tools[0].category ? catalog.filter((tool) => tool.category === tools[0].category && !ids.includes(tool.id)).slice(0, 5) : [];
  // The leaders of each job, closest race first. A runaway leader is no matchup.
  const matchups = tools.length ? [] : SLOTS.flatMap((slot): [Row, Row][] => { const [a, b] = catalog.filter((tool) => tool.category === slot.category); return a && b && b.companies / a.companies >= 0.1 ? [[a, b]] : []; }).sort((x, y) => y[1].companies / y[0].companies - x[1].companies / x[0].companies);
  const moves = switches.filter((change) => change.dropped.some((tool) => ids.includes(tool.id)) && change.added.some((tool) => ids.includes(tool.id)));
  const kept = new Map(rates.tools.map((tool) => [tool.id, tool]));
  const eitherOr = apart.filter((pair) => pair.tools.every((tool) => ids.includes(tool.id)));
  const name = (id: number) => tools.find((tool) => tool.id === id)!;
  const profiles = comparison?.profiles ?? [];
  const said = comparison ? verdicts(comparison, new Map(tools.map((tool) => [tool.id, tool.name]))) : [];
  // Prices are shown once two of the tools publish some: one price beside blanks compares nothing.
  const priceOf = new Map(prices.map((item) => [item.id, item])), offers = prices.filter((item) => item.status === "public").map((item) => item.offer);
  const board = offers.length > 1 ? { start: startingNeed(offers, category?.id ?? null), metrics: sharedMetrics(offers).filter((id) => id !== "seats" && prices.filter((item) => item.offer.rates.some((rate) => rate.metric === id && rate.price !== null)).length > 1).slice(0, 4) } : null;
  const row = (label: string, cell: (profile: ToolProfile, index: number) => React.ReactNode, note?: string) => (
    <tr><th scope="row">{label}{note ? <small>{note}</small> : null}</th>{profiles.map((profile, index) => <td key={profile.id}>{cell(profile, index) ?? <span className="unknown">Too little evidence</span>}</td>)}</tr>
  );
  const links = (companies: { id: number; name: string; slug: string | null }[]) => companies.map((company, index) => <span key={company.id}>{index ? ", " : ""}<Link href={companyHref(company)}>{company.name}</Link></span>);
  return (
    <>
      {tools.length > 1 ? <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, { name: "Compare tools", url: `${SITE_URL}/versus` }, { name: tools.map((tool) => tool.name).join(" vs "), url: SITE_URL + versusHref(tools) }])} /> : null}
      {tools.length > 1 ? (
        <section className="opening faceoff">
          <h1 className="sr">{tools.map((tool) => tool.name).join(" vs ")}</h1>
          <div className="corners" aria-hidden="true">{tools.map((tool, index) => <Fragment key={tool.id}>{index ? <i>vs</i> : null}<span><Logo domain={tool.domain} tool={tool.name} size={tools.length > 2 ? 48 : 72} /><strong>{tool.name}</strong></span></Fragment>)}</div>
          {tools.length === 2 ? <Split tools={[profiles[0], profiles[1]]} /> : null}
          {said.length ? <ul className="verdicts">{said.map((line) => <li key={line.kind}>{line.tool ? <Logo domain={name(line.tool).domain} tool={name(line.tool).name} size={24} /> : <Equal size={24} strokeWidth={1.75} aria-hidden="true" />}{line.text}</li>)}</ul> : null}
        </section>
      ) : (
        <section className="opening"><h1>{tools.length ? `${tools[0].name} or…` : "This or that?"}</h1><p>{tools.length ? "Pick what to put it against." : "Pick a matchup to see who uses each and how they differ."}</p>{tools.length ? null : <CompareTabs current="tools" />}</section>
      )}
      {tools.length === 1 && rivals.length ? <div className="matchups">{rivals.map((tool) => <Matchup key={tool.id} tools={[{ ...tools[0], companies: catalog.find((item) => item.id === tools[0].id)?.companies ?? 0 }, tool]} label={slotFor(tools[0].category) ? undefined : category?.label} />)}</div> : null}
      {matchups.length ? <div className="matchups">{matchups.map((pair) => <Matchup key={pair[0].id} tools={pair} />)}</div> : null}
      {!tools.length && apart.length ? (
        <section className="block after" id="either-or">
          <h2>Either, or</h2>
          <p className="lede">Rivals that rarely share a stack: companies pick one. <Link href="/method#rivals">How this is worked out</Link></p>
          <RivalList rows={apart} />
        </section>
      ) : null}
      {tools.length < MAX ? (
        <div className="add-tool">
          {tools.length > 1 && rivals.length ? <><span>Add</span>{rivals.map((tool) => <Link key={tool.id} href={versusHref([...tools, tool])}><Logo domain={tool.domain} tool={tool.name} size={20} />{tool.name}</Link>)}</> : null}
          <VersusPicker selected={tools.map(vendorToken)} />
        </div>
      ) : null}
      {comparison && tools.length > 1 ? (
        <div className="scroll" role="region" aria-label="Tool comparison" tabIndex={0}>
          <table className={`ledger compare versus${tools.length < 3 ? " fits" : ""}`}>
            <thead><tr><th scope="col"><span className="skip-label">Measure</span></th>{tools.map((tool) => (
              <th scope="col" key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} />{tool.name}</Link>
                <Link className="remove" href={versusHref(tools.filter((other) => other.id !== tool.id))} aria-label={`Remove ${tool.name}`}>Remove</Link></th>
            ))}</tr></thead>
            <tbody>
              {row("Companies", (profile) => { const at = reach.get(profile.id); return <><strong>{profile.companies.toLocaleString("en-US")}</strong>{at && name(profile.id).category ? <small>Number {at.rank} of {at.of} in {categoryById(name(profile.id).category!)?.label}</small> : null}</>; }, "with public evidence")}
              {board ? <>
                {row("Starts at", (profile) => { const price = priceOf.get(profile.id); return price ? <StartsAt offer={price.offer} category={name(profile.id).category} /> : <span className="unknown">Not published</span>; }, "cheapest way to pay")}
                {row("Free plan", (profile) => { const price = priceOf.get(profile.id); return price?.offer.plans.length ? <>{headline(price.offer).free ? "Yes" : "None published"}</> : <span className="unknown">Not published</span>; })}
                {row("Charges by", (profile) => { const price = priceOf.get(profile.id), models = price ? headline(price.offer).models : []; return models.length ? <>{models.join(", ")}</> : <span className="unknown">Not published</span>; })}
                {board.metrics.map((id) => <Fragment key={id}>{row(id === "payment_percent" ? "Payment fee" : metricById(id)!.label, (profile) => { const price = priceOf.get(profile.id); return price ? <UnitPrices offer={price.offer} metric={id} divide={sharedUnit(offers, id).divide} /> : <span className="unknown">Not published</span>; }, sharedUnit(offers, id).unit)}</Fragment>)}
              </> : null}
              {row("Evidence", (profile) => profile.companies ? <><strong>{percent(profile.strength.strong + profile.strength.good, profile.companies)}</strong> strong or good<small>{profile.latest ? `Newest source seen ${monthLabel(profile.latest)}` : null}</small></> : null, "the rest is a vendor’s customer page")}
              {row(`Founded ${comparison.youngFrom} or later`, (profile) => profile.dated >= 10 ? <><strong>{percent(profile.young, profile.dated)}</strong><small>{profile.young.toLocaleString("en-US")} of {profile.dated.toLocaleString("en-US")} with a known year</small></> : null)}
              {row(`Founded before ${comparison.oldUntil + 1}`, (profile) => profile.dated >= 10 ? <><strong>{percent(profile.old, profile.dated)}</strong><small>{profile.old.toLocaleString("en-US")} of {profile.dated.toLocaleString("en-US")} with a known year</small></> : null)}
              {ids.some((id) => kept.has(id)) ? row("Still listed two years on", (profile) => { const rate = kept.get(profile.id); return rate ? <><strong>{keptShare(rate)}</strong><small>{rate.kept} of {rate.listed} companies</small></> : null; }, "of companies whose old vendor lists named it") : null}
              {row("Most common sectors", (profile) => profile.sectors.length ? <ul>{profile.sectors.slice(0, 4).map((sector) => <li key={sector.id}><Link href={findHref([name(profile.id)], [], new URLSearchParams({ sector: sector.id }))}>{sector.label}</Link> <span className="count">{percent(sector.companies, profile.companies)}</span></li>)}</ul> : null, "a company can be in several")}
              {row("Stands out beside it", (_, index) => { const pairs = pickPairs(pairings[index].paired, pairings[index].customers, base, 5); return pairs ? <ul>{pairs.rows.map((tool) => <li key={tool.id}><Link href={vendorHref(tool)}>{tool.name}</Link> <span className="count">{percent(tool.share, 1)}</span></li>)}</ul> : null; }, "tools its customers use more than most do")}
              {row(tools.length > 1 ? "Uses only this one" : "Companies", (profile) => profile.examples.length ? <>{links(profile.examples)}. <Link className="soft" href={findHref([name(profile.id)], tools.filter((tool) => tool.id !== profile.id))}>See all</Link></> : null, tools.length > 1 ? "of the tools compared, as far as is known" : undefined)}
            </tbody>
          </table>
        </div>
      ) : null}
      {board ? (
        <section className="block" id="pricing">
          <h2>What each would cost you</h2>
          <p className="lede">Pick what you would use. Each tool is shown on its cheapest published plan that covers it.</p>
          <PriceBoard key={ids.join()} tools={tools.map((tool) => boardTool(tool, priceOf.get(tool.id), tool.category))} measures={measuresFor(offers, board.start)} start={board.start} billing="monthly" free={false} />
          <p className="caveat">List prices from each tool’s own pricing page, before discounts, taxes and limits the page states only in words. <Link href="/method#pricing">How prices are compared</Link></p>
        </section>
      ) : null}
      {comparison?.pairs.length ? (
        <section className="block">
          <h2>Companies using both</h2>
          {eitherOr.map((pair) => <p key={pair.tools.map((tool) => tool.id).join(" ")} className="lede">Most companies pick one: only {pair.both} list both {pair.tools[0].name} and {pair.tools[1].name} themselves, where about {Math.round(pair.expected)} would be expected. <Link href="/method#rivals">How this is worked out</Link></p>)}
          <ul className="both">{comparison.pairs.map((pair) => (
            <li key={`${pair.a} ${pair.b}`}><h3><Link href={findHref([name(pair.a), name(pair.b)])}>{name(pair.a).name} and {name(pair.b).name}</Link> <span className="count">{plural(pair.companies, "company", "companies")}</span></h3><p>{links(pair.examples)}{pair.companies > pair.examples.length ? " and more" : ""}</p></li>
          ))}</ul>
          <p className="caveat">A company can be named by both because it moved from one to the other: older sources stay online.</p>
        </section>
      ) : null}
      {moves.length ? <section className="block"><h2>Switched from one to the other</h2><p className="lede">Companies whose published vendor list dropped one and added the other.</p><SwitchList rows={moves.slice(0, 20)} /></section> : null}
      {tools.length > 1 ? <p className="caveat">Counts are public evidence, not market share: a vendor that publishes more customer stories has more companies here. <Link href="/method">How this is collected</Link></p> : null}
    </>
  );
}
