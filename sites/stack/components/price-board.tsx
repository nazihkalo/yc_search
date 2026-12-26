"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { amountsFor, choicesFor, HINTS, measureOf, oneMeasure, type ChoiceGroup, type Measure } from "../../../lib/stack/pricing/compare";
import { inDollars, money } from "../../../lib/stack/pricing/currency";
import { estimate, type Estimate, type Need } from "../../../lib/stack/pricing/estimate";
import { metricById } from "../../../lib/stack/pricing/metrics";
import type { Offer } from "../../../lib/stack/pricing/normalize";
import { vendorHref } from "../links";
import { Logo } from "./logo";

export type BoardTool = { id: number; name: string; slug: string | null; domain: string | null; offer: Offer | null; status: "public" | "contact" | "none" | "blocked" | null; url: string | null; /** Its price for use, when it is bought that way. */ use: { amount: string; unit: string; plans: string | null } | null };
const FOLD = 12;

/** "50K", but "5,840" where rounding would hide what was picked. */
const compact = (value: number) => value.toLocaleString("en-US", value < 10_000 && value % 500 ? {} : { notation: "compact", maximumFractionDigits: 1 });
const amountOf = (id: string, value: number) => (id === "payment_percent" ? `$${compact(value)}` : compact(value));
const BILLING = [["monthly", "Monthly"], ["yearly", "Yearly"]] as const, FREE = [["", "Paid plans only"], ["1", "Free plans too"]] as const;

const why = (tool: BoardTool, result: Estimate, model: string | null) => {
  if (tool.status === "blocked") return "Its site does not let us read the pricing page";
  if (!tool.offer || tool.status === "none" || tool.status === null) return "No published prices found";
  if (tool.status === "contact" || result.gap === "quote") return "Prices on request";
  if (model) return `No published price for ${model}`;
  if (result.gap === "use") return "Charges for use, not by the user";
  if (result.gap === "unit") return `Priced by ${metricById(result.missing[0])?.label.toLowerCase() ?? "something else"}`;
  if (result.gap === "need") return `No published price for ${result.missing.map((id) => metricById(id)?.label.toLowerCase() ?? id).join(" and ")}`;
  return "Prices published, but not in a form that can be compared";
};

/** The model or machine an id stands for. One that none of these tools sells, from an old address, is no choice at all. */
function pickOf(choices: ChoiceGroup[], id: string, machine: boolean) {
  const group = choices.find((entry) => entry.id === id.split("/")[0]), model = group?.models.find((entry) => entry.id === id);
  if (!group) return { group, model, picked: "", modelLabel: null, sought: null };
  const own = group.id === "other" || model?.label.toLowerCase().includes(group.label.toLowerCase());
  const modelLabel = model ? (own ? model.label : `${group.label} ${model.label}`) : machine ? group.label : `each tool’s cheapest ${group.id === "other" ? "other" : group.label} model`;
  return { group, model, picked: model?.id ?? group.id, modelLabel, sought: model || machine ? modelLabel : group.id === "other" ? "one of these models" : `a ${group.label} model` };
}

/** One question and its answers, each a button. */
function Ask({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <div className="question" role="group" aria-label={label}><p>{label}</p><div><div className="options">{children}</div>{hint ? <small>{hint}</small> : null}</div></div>;
}
const Pick = ({ on, count, onClick, children }: { on: boolean; count?: number; onClick: () => void; children: React.ReactNode }) => <button type="button" className="pick" aria-pressed={on} onClick={onClick}>{children}{count ? <small aria-label={`${count} ${count === 1 ? "tool" : "tools"}`}>{count}</small> : null}</button>;
/** The first few answers, whichever is chosen, and a way to the rest. */
function Few<T extends { id: string }>({ all, chosen, limit, children }: { all: T[]; chosen: string; limit: number; children: (item: T) => React.ReactNode }) {
  const [open, setOpen] = useState(false), few = open || all.length <= limit + 1 ? all : all.filter((item, index) => index < limit || item.id === chosen);
  return <>{few.map(children)}{few.length < all.length ? <button type="button" className="pick more" onClick={() => setOpen(true)}>{all.length - few.length} more</button> : null}</>;
}

/** Tools ranked by what they would cost for the use picked. The picks are kept in the address. */
export function PriceBoard({ tools, measures, start, billing: firstBilling, free: firstFree, item: firstItem = "" }: { tools: BoardTool[]; measures: Measure[]; start: Need; billing: "monthly" | "yearly"; free: boolean; item?: string }) {
  const [need, setNeed] = useState(() => oneMeasure(start)), [item, setItem] = useState(firstItem), [billing, setBilling] = useState(firstBilling), [free, setFree] = useState(firstFree);
  const [typing, setTyping] = useState(false), [search, setSearch] = useState(""), [open, setOpen] = useState(false);
  const measure = measureOf(need), parts = Object.keys(need).filter((id) => id !== "seats" || measure === "seats"), machine = measure === "gpu_hours";
  const offers = useMemo(() => tools.map((tool) => (tool.offer ? inDollars(tool.offer) : null)), [tools]);
  const usualNeed = measures.find((entry) => entry.id === measure)?.need;
  const choices = useMemo(() => (usualNeed ? choicesFor(offers.filter((offer) => offer !== null), usualNeed) : []), [offers, usualNeed]);
  const { group, model, picked, modelLabel, sought } = useMemo(() => pickOf(choices, item, machine), [choices, item, machine]);
  const change = (next: Partial<{ need: Need; item: string; billing: "monthly" | "yearly"; free: boolean }>) => {
    const now = { need, item: picked, billing, free, ...next };
    setNeed(now.need); setItem(now.item); setBilling(now.billing); setFree(now.free);
    const params = new URLSearchParams(Object.entries(now.need).filter(([, amount]) => amount > 0).map(([id, amount]) => [id, String(amount)]));
    if (now.billing === "yearly") params.set("billing", "yearly");
    if (now.free) params.set("free", "1");
    if (now.item) params.set("item", now.item);
    window.history.replaceState(null, "", `${window.location.pathname}?${params}${window.location.hash}`);
  };
  const seats: Need = need.seats && measure !== "seats" ? { seats: need.seats } : {};
  const pickMeasure = (next: Measure) => { setTyping(false); setSearch(""); setOpen(false); change({ need: { ...next.need, ...(next.id === "seats" ? {} : seats) }, item: next.id === measure ? picked : "" }); };
  const rows = useMemo(() => tools.map((tool, index) => {
    const offer = offers[index], result: Estimate = offer && Object.values(need).some((amount) => amount > 0) ? estimate(offer, need, { billing, free, item: picked || undefined }) : { best: null, gap: "none", missing: [] };
    return { tool, offer, result, converted: Boolean(offer && tool.offer!.currency !== "USD") };
  }), [tools, offers, need, billing, free, picked]);
  // The number of users is only asked for when it would change a price.
  const askSeats = useMemo(() => measure !== "seats" && (Boolean(need.seats) || offers.some((offer) => {
    if (!offer) return false;
    const cost = (users: number) => estimate(offer, { ...need, seats: users }, { billing, free, item: picked || undefined }).best?.cost;
    const one = cost(1);
    return one !== undefined && one !== cost(25);
  })), [offers, measure, need, billing, free, picked]);
  const priced = rows.filter((row) => row.result.best).sort((a, b) => Number(a.result.best!.loose) - Number(b.result.best!.loose) || a.result.best!.cost - b.result.best!.cost), byUse = rows.filter((row) => row.result.gap === "use" && row.tool.use), rest = rows.filter((row) => !row.result.best && !byUse.includes(row));
  const most = Math.max(...priced.map((row) => row.result.best!.cost), 0), shown = open ? priced : priced.slice(0, FOLD);
  /** Another measure that does give this tool a figure, one click away. */
  const other = (offer: Offer | null) => (offer ? measures.find((entry) => entry.id !== measure && estimate(offer, entry.need, { billing, free }).best) : undefined);
  const switchTo = (offer: Offer | null) => { const next = other(offer); return next ? <button type="button" className="link" onClick={() => pickMeasure(next)}>Price by {next.label.toLowerCase()}</button> : null; };

  // Only amounts that at least one tool has a price for.
  const amounts = useMemo(() => {
    const ids = Object.keys(usualNeed ?? need).filter((id) => id !== "seats" || measure === "seats");
    return amountsFor(ids[0]).map((_, index): Need => Object.fromEntries(ids.map((id) => [id, amountsFor(id)[index]]))).filter((amount) => offers.some((offer) => { const result = offer && estimate(offer, amount, { billing: "monthly", free: false }); return result && (result.best || result.gap === "use"); }));
  }, [offers, usualNeed, need, measure]);
  const same = (amount: Need) => Object.keys(amount).length === parts.length && Object.entries(amount).every(([id, value]) => need[id] === value);
  const custom = typing || !amounts.some(same);
  const noun = measure === "tokens" ? "tokens" : metricById(measure)!.noun, monthly = measure === "seats" || metricById(measure)?.monthly;
  const said = measure === "tokens" ? `${parts.map((id) => `${compact(need[id])} ${id === "output_tokens" ? "output" : "input"}`).join(" and ")} tokens` : measure === "payment_percent" ? `taking $${need[measure].toLocaleString("en-US")} in payments` : `${need[measure].toLocaleString("en-US")} ${need[measure] === 1 ? noun.replace(/s$/, "") : noun}`;
  const wanted = search.trim().toLowerCase().replace(/[^a-z0-9.]+/g, ""), found = wanted ? choices.flatMap((entry) => (entry.models.length ? entry.models : [entry]).filter((one) => `${entry.label}${one.label}`.toLowerCase().replace(/[^a-z0-9.]+/g, "").includes(wanted))) : [];
  const models = choices.reduce((sum, entry) => sum + Math.max(entry.models.length, 1), 0);
  return (
    <div className="price-board">
      <div className="questions">
        {measures.length > 1 ? <Ask label="Compare prices for"><Few all={measures} chosen={measure} limit={6}>{(entry) => <Pick key={entry.id} on={entry.id === measure} onClick={() => pickMeasure(entry)}>{entry.label}</Pick>}</Few></Ask> : null}
        <Ask label={measure === "payment_percent" ? "How much in payments a month?" : `How many ${noun}${monthly ? "" : " a month"}?`} hint={HINTS[measure]}>
          {amounts.map((amount, index) => <Pick key={index} on={!custom && same(amount)} onClick={() => { setTyping(false); change({ need: { ...amount, ...seats } }); }}>{measure === "tokens" ? <>{compact(amount.input_tokens)} in, {compact(amount.output_tokens)} out</> : amountOf(measure, amount[measure])}</Pick>)}
          <Pick on={custom} onClick={() => setTyping(true)}>Custom</Pick>
          {custom ? <span className="typed">{parts.map((id) => <label key={id}><span className={measure === "tokens" ? undefined : "sr"}>{measure === "tokens" ? (id === "output_tokens" ? "Out" : "In") : metricById(id)!.label}</span>
            <input inputMode="numeric" autoFocus={typing && id === parts[0]} onFocus={(event) => event.target.select()} value={need[id] ? need[id].toLocaleString("en-US") : ""} onChange={(event) => { setTyping(true); change({ need: { ...need, [id]: Math.min(Number(event.target.value.replace(/\D/g, "")), 1e12) } }); }} /></label>)}</span> : null}
        </Ask>
        {models > 1 ? <Ask label={machine ? "Which GPU?" : "Which model?"} hint={tools.length > 2 ? `The number is how many tools have a price for it.` : undefined}>
          <Pick on={!picked} onClick={() => { setSearch(""); change({ item: "" }); }}>Cheapest of each tool</Pick>
          <Few all={choices} chosen={group?.id ?? ""} limit={9}>{(entry) => <Pick key={entry.id} on={entry.id === group?.id} count={tools.length > 2 ? entry.tools : undefined} onClick={() => { setSearch(""); change({ item: entry.id }); }}>{entry.label}</Pick>}</Few>
          {models > 12 ? <input className="find" type="search" value={search} placeholder={machine ? "Find a GPU" : "Find a model"} aria-label={machine ? "Find a GPU" : "Find a model"} maxLength={60} onChange={(event) => setSearch(event.target.value)} /> : null}
          {wanted || group && group.models.length > 1 ? <div className="options within" role="group" aria-label={wanted ? "Found" : `${group!.label} models`}>
            {wanted ? (found.length ? found.slice(0, 12).map((entry) => <Pick key={entry.id} on={entry.id === picked} count={tools.length > 2 ? entry.tools : undefined} onClick={() => { setSearch(""); change({ item: entry.id }); }}>{entry.label}</Pick>) : <p>None of these tools has a price for “{search.trim()}”.</p>)
              : <><Pick on={!model} onClick={() => change({ item: group!.id })}>Cheapest {group!.id === "other" ? "of these" : group!.label}</Pick><Few key={group!.id} all={group!.models} chosen={picked} limit={6}>{(entry) => <Pick key={entry.id} on={entry.id === picked} count={tools.length > 2 ? entry.tools : undefined} onClick={() => change({ item: entry.id })}>{entry.label}</Pick>}</Few></>}
          </div> : null}
        </Ask> : null}
        {askSeats ? <Ask label="How many people need a login?">{[1, 5, 10, 25, 50, 100].map((users) => <Pick key={users} on={(need.seats ?? 1) === users} onClick={() => change({ need: { ...Object.fromEntries(parts.map((id) => [id, need[id]])), ...(users > 1 ? { seats: users } : {}) } })}>{users}</Pick>)}</Ask> : null}
      </div>
      <div className="board-head">
        <h3>{measure === "payment_percent" ? "Monthly cost of " : measure === "seats" ? "Monthly cost for " : "Monthly cost of "}{said}{modelLabel ? ` on ${modelLabel}` : ""}{askSeats && need.seats ? `, ${need.seats} logins` : ""}</h3>
        <div className="switch" role="group" aria-label="Billing">{BILLING.map(([value, label]) => <button key={value} type="button" aria-pressed={billing === value} onClick={() => change({ billing: value })}>{label}</button>)}</div>
        <div className="switch" role="group" aria-label="Plans">{FREE.map(([value, label]) => <button key={value} type="button" aria-pressed={free === Boolean(value)} onClick={() => change({ free: Boolean(value) })}>{label}</button>)}</div>
      </div>
      {priced.some((row) => row.result.best!.loose) && priced.some((row) => !row.result.best!.loose) ? <p className="count">Listed last: tools whose price depends on something not asked above, or whose page does not say what it covers.</p> : null}
      <p className="sr" role="status">{priced.length} of {tools.length} tools priced</p>
      {priced.length ? (
        <ol className="costs">{shown.map(({ tool, result, converted }) => {
          const best = result.best!, notes = [...new Set([...(converted ? [`Converted from ${tool.offer!.currency}`] : []), ...best.notes])];
          return (
            <li key={tool.id}>
              <Link className="vendor" href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span>{tool.name}</span></Link>
              <div className="measure"><span className="bar" style={{ width: `${most ? Math.max((best.cost / most) * 100, 0.5) : 0}%` }} aria-hidden="true" /><strong>{converted ? "≈ " : ""}{money(best.cost)}<small> a month</small></strong></div>
              <p><span>{best.lines.length && best.lines.every((line) => line.item) ? <><strong>{best.lines[0].item!.name}</strong><small>{best.lines.map((line) => `${money(line.amount)} for ${line.item!.of}`).join(" + ")}</small></>
                : <>{best.product && best.product !== tool.name && best.product !== best.plan ? `${best.product} ` : ""}{best.plan}{best.lines.length > 1 || best.lines[0] && !best.lines[0].label.endsWith(" plan") ? `: ${best.lines.map((line) => `${line.label} ${money(line.amount)}`).join(" + ")}` : ""}</>}</span>
                {notes.length ? <small>{notes.join(". ")}</small> : null}</p>
            </li>
          );
        })}</ol>
      ) : byUse.length ? null : <p className="empty">None of these tools publishes a price for this. Pick another amount.</p>}
      {priced.length > FOLD ? <button type="button" className="button quiet" onClick={() => setOpen(!open)}>{open ? `Show the ${FOLD} cheapest` : `Show all ${priced.length}`}</button> : null}
      {byUse.length ? (
        <>
          <h3 className="rates-title">Pay as you go</h3>
          <p className="count">These charge for use, so a number of users gives no monthly cost.</p>
          <ul className="costs">{byUse.map(({ tool, offer }) => (
            <li key={tool.id}>
              <Link className="vendor" href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span>{tool.name}</span></Link>
              <p><strong>{tool.use!.amount}</strong> {tool.use!.unit}</p>
              <p>{tool.use!.plans ? <small>{tool.use!.plans}</small> : null}{switchTo(offer)}</p>
            </li>
          ))}</ul>
        </>
      ) : null}
      {rest.length ? (
        <details className="unpriced" open={tools.length <= 4}><summary>{rest.length} {rest.length === 1 ? "tool has" : "tools have"} no figure for this</summary>
          <ul>{rest.map(({ tool, offer, result }) => <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={20} />{tool.name}</Link> <span>{why(tool, result, sought)}{tool.status === "public" ? <> {switchTo(offer)}</> : null}{tool.url ? <> · <a href={tool.url} target="_blank" rel="noopener noreferrer nofollow">Pricing page</a></> : null}</span></li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}
