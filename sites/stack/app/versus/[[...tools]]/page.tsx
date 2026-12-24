import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";

import { monthLabel } from "../../../../../lib/stack/freshness";
import { pickPairs } from "../../../../../lib/stack/pairing";
import { categoryById, getPairing } from "../../../../../lib/stack/queries";
import { getToolsByToken, type ToolProfile } from "../../../../../lib/stack/tool-queries";
import { SITE_URL } from "../../../brand";
import { getCatalog, getPairingBase, getReach, getSwitches, getToolComparison } from "../../../cached";
import { CompareTabs } from "../../../components/compare-tabs";
import { JsonLd, breadcrumbData } from "../../../components/json-ld";
import { Logo } from "../../../components/logo";
import { SwitchList } from "../../../components/switch-list";
import { VersusPicker } from "../../../components/versus-picker";
import { companyHref, findHref, idFromToken, inOrder, plural, vendorHref, vendorToken, versusHref } from "../../../links";
import { VERSUS_MIN_COMPANIES } from "../../../sitemap";

export const dynamic = "force-dynamic";
const MAX = 4;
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
  const [comparison, catalog, reach, base, pairings, switches] = await Promise.all([ids.length ? getToolComparison(ids) : null, getCatalog(), getReach(ids), getPairingBase(), Promise.all(ids.map((id) => getPairing(id))), getSwitches()]);
  const category = tools.length && tools.every((tool) => tool.category === tools[0].category) && tools[0].category ? categoryById(tools[0].category) : null;
  const rivals = tools.length && tools[0].category ? catalog.filter((tool) => tool.category === tools[0].category && !ids.includes(tool.id)).slice(0, 5) : [];
  const starters = tools.length ? [] : (["identity-providers", "observability", "app-db", "payments"] as const).flatMap((id) => { const pair = catalog.filter((tool) => tool.category === id).slice(0, 2); return pair.length === 2 ? [inOrder(pair)] : []; });
  const moves = switches.filter((change) => change.dropped.some((tool) => ids.includes(tool.id)) && change.added.some((tool) => ids.includes(tool.id)));
  const name = (id: number) => tools.find((tool) => tool.id === id)!;
  const profiles = comparison?.profiles ?? [];
  const row = (label: string, cell: (profile: ToolProfile, index: number) => React.ReactNode, note?: string) => (
    <tr><th scope="row">{label}{note ? <small>{note}</small> : null}</th>{profiles.map((profile, index) => <td key={profile.id}>{cell(profile, index) ?? <span className="unknown">Too little evidence</span>}</td>)}</tr>
  );
  const links = (companies: { id: number; name: string; slug: string | null }[]) => companies.map((company, index) => <span key={company.id}>{index ? ", " : ""}<Link href={companyHref(company)}>{company.name}</Link></span>);
  return (
    <>
      {tools.length > 1 ? <JsonLd data={breadcrumbData([{ name: "Home", url: SITE_URL }, { name: "Compare tools", url: `${SITE_URL}/versus` }, { name: tools.map((tool) => tool.name).join(" vs "), url: SITE_URL + versusHref(tools) }])} /> : null}
      <section className="intro"><h1>{tools.length > 1 ? tools.map((tool) => tool.name).join(" vs ") : "Compare tools"}</h1><CompareTabs current="tools" />
        <p>{tools.length > 1 ? "Which companies use each, and how they differ." : "Pick up to four tools to see which companies use each."}{category && tools.length > 1 ? <> See all <Link href={`/category/${category.id}`}>{category.label}</Link>.</> : null}</p></section>
      {tools.length < MAX ? <VersusPicker selected={tools.map(vendorToken)} /> : null}
      {rivals.length && tools.length < MAX ? <p className="suggest">Add: {rivals.map((tool, index) => <span key={tool.id}>{index ? ", " : ""}<Link href={versusHref([...tools, tool])}>{tool.name}</Link></span>)}</p> : null}
      {starters.length ? <p className="suggest">For example: {starters.map((pair, index) => <span key={pair[0].id}>{index ? ", " : ""}<Link href={versusHref(pair)}>{pair.map((tool) => tool.name).join(" vs ")}</Link></span>)}</p> : null}
      {comparison ? (
        <div className="scroll" role="region" aria-label="Tool comparison" tabIndex={0}>
          <table className={`ledger compare versus${tools.length < 3 ? " fits" : ""}`}>
            <thead><tr><th scope="col"><span className="skip-label">Measure</span></th>{tools.map((tool) => (
              <th scope="col" key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} />{tool.name}</Link>
                <Link className="remove" href={versusHref(tools.filter((other) => other.id !== tool.id))} aria-label={`Remove ${tool.name}`}>Remove</Link></th>
            ))}</tr></thead>
            <tbody>
              {row("Companies", (profile) => { const at = reach.get(profile.id); return <><strong>{profile.companies.toLocaleString("en-US")}</strong>{at && name(profile.id).category ? <small>Number {at.rank} of {at.of} in {categoryById(name(profile.id).category!)?.label}</small> : null}</>; }, "with public evidence")}
              {row("Evidence", (profile) => profile.companies ? <><strong>{percent(profile.strength.strong + profile.strength.good, profile.companies)}</strong> strong or good<small>{profile.latest ? `Newest source seen ${monthLabel(profile.latest)}` : null}</small></> : null, "the rest is a vendor’s customer page")}
              {row(`Founded ${comparison.youngFrom} or later`, (profile) => profile.dated >= 10 ? <><strong>{percent(profile.young, profile.dated)}</strong><small>{profile.young.toLocaleString("en-US")} of {profile.dated.toLocaleString("en-US")} with a known year</small></> : null)}
              {row(`Founded before ${comparison.oldUntil + 1}`, (profile) => profile.dated >= 10 ? <><strong>{percent(profile.old, profile.dated)}</strong><small>{profile.old.toLocaleString("en-US")} of {profile.dated.toLocaleString("en-US")} with a known year</small></> : null)}
              {row("Most common sectors", (profile) => profile.sectors.length ? <ul>{profile.sectors.slice(0, 4).map((sector) => <li key={sector.id}><Link href={findHref([name(profile.id)], [], new URLSearchParams({ sector: sector.id }))}>{sector.label}</Link> <span className="count">{percent(sector.companies, profile.companies)}</span></li>)}</ul> : null, "a company can be in several")}
              {row("Stands out beside it", (_, index) => { const pairs = pickPairs(pairings[index].paired, pairings[index].customers, base, 5); return pairs ? <ul>{pairs.rows.map((tool) => <li key={tool.id}><Link href={vendorHref(tool)}>{tool.name}</Link> <span className="count">{percent(tool.share, 1)}</span></li>)}</ul> : null; }, "tools its customers use more than most do")}
              {row(tools.length > 1 ? "Uses only this one" : "Companies", (profile) => profile.examples.length ? <>{links(profile.examples)}. <Link className="soft" href={findHref([name(profile.id)], tools.filter((tool) => tool.id !== profile.id))}>See all</Link></> : null, tools.length > 1 ? "of the tools compared, as far as is known" : undefined)}
            </tbody>
          </table>
        </div>
      ) : null}
      {comparison?.pairs.length ? (
        <section className="block">
          <h2>Companies using both</h2>
          <ul className="both">{comparison.pairs.map((pair) => (
            <li key={`${pair.a} ${pair.b}`}><h3><Link href={findHref([name(pair.a), name(pair.b)])}>{name(pair.a).name} and {name(pair.b).name}</Link> <span className="count">{plural(pair.companies, "company", "companies")}</span></h3><p>{links(pair.examples)}{pair.companies > pair.examples.length ? " and more" : ""}</p></li>
          ))}</ul>
          <p className="caveat">A company can be named by both because it moved from one to the other: older sources stay online.</p>
        </section>
      ) : null}
      {moves.length ? <section className="block"><h2>Moves between them</h2><p className="lede">Companies whose published vendor list dropped one and added the other.</p><SwitchList rows={moves.slice(0, 20)} /></section> : null}
      {tools.length > 1 ? <p className="caveat">Counts are public evidence, not market share: a vendor that publishes more customer stories has more companies here. <Link href="/method">How this is collected</Link></p> : null}
    </>
  );
}
