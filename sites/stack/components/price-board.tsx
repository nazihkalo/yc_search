"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { usual } from "../../../lib/stack/pricing/compare";
import { inDollars, money } from "../../../lib/stack/pricing/currency";
import { CHOSEN, estimate, type Estimate, type Need } from "../../../lib/stack/pricing/estimate";
import { metricById } from "../../../lib/stack/pricing/metrics";
import type { Offer } from "../../../lib/stack/pricing/normalize";
import { vendorHref } from "../links";
import { Logo } from "./logo";

export type BoardTool = { id: number; name: string; slug: string | null; domain: string | null; offer: Offer | null; status: "public" | "contact" | "none" | "blocked" | null; url: string | null; /** Its price for use, when it is bought that way. */ use: { amount: string; unit: string; plans: string | null } | null };
const FOLD = 12;

const why = (tool: BoardTool, result: Estimate) => {
  if (tool.status === "blocked") return "Its site does not let us read the pricing page";
  if (!tool.offer || tool.status === "none" || tool.status === null) return "No published prices found";
  if (tool.status === "contact" || result.gap === "quote") return "Prices on request";
  if (result.gap === "use") return "Charges for use, not by the user. Add usage above to see a figure";
  if (result.gap === "unit") return `Priced by ${metricById(result.missing[0])?.label.toLowerCase() ?? "something else"}. Add that above to see a figure`;
  if (result.gap === "need") return `No published price for ${result.missing.map((id) => metricById(id)?.label.toLowerCase() ?? id).join(" and ")}`;
  return "Prices published, but not in a form that can be compared";
};

/** Tools ranked by what they would cost for the amounts entered. The amounts are kept in the address. */
export function PriceBoard({ tools, offered, start, billing: firstBilling, free: firstFree, item: firstItem = "" }: { tools: BoardTool[]; offered: string[]; start: Need; billing: "monthly" | "yearly"; free: boolean; item?: string }) {
  const [item, setItem] = useState(firstItem);
  const [need, setNeed] = useState(start), [billing, setBilling] = useState(firstBilling), [free, setFree] = useState(firstFree), [open, setOpen] = useState(false);
  const share = (next: Need, nextBilling: string, nextFree: boolean, nextItem = item) => {
    const params = new URLSearchParams(Object.entries(next).filter(([, amount]) => amount > 0).map(([id, amount]) => [id, String(amount)]));
    if (nextBilling === "yearly") params.set("billing", "yearly");
    if (nextFree) params.set("free", "1");
    if (nextItem.trim()) params.set("item", nextItem.trim());
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  };
  const change = (next: Need) => { setNeed(next); share(next, billing, free); };
  const rows = useMemo(() => tools.map((tool) => {
    const offer = tool.offer ? inDollars(tool.offer) : null;
    const result: Estimate = offer ? estimate(offer, need, { billing, free, item: item.trim() || undefined }) : { best: null, gap: "none", missing: [] };
    return { tool, result, converted: Boolean(offer && tool.offer!.currency !== "USD") };
  }), [tools, need, billing, free, item]);
  const priced = rows.filter((row) => row.result.best).sort((a, b) => Number(a.result.best!.loose) - Number(b.result.best!.loose) || a.result.best!.cost - b.result.best!.cost), byUse = rows.filter((row) => row.result.gap === "use" && row.tool.use), rest = rows.filter((row) => !row.result.best && !byUse.includes(row));
  const most = Math.max(...priced.map((row) => row.result.best!.cost), 0), shown = open ? priced : priced.slice(0, FOLD);
  const used = Object.keys(need), unused = offered.filter((id) => !(id in need));
  return (
    <div className="price-board">
      <form className="needs" onSubmit={(event) => event.preventDefault()} aria-label="What you would use each month">
        {used.map((id) => {
          const metric = metricById(id)!;
          return (
            <div className="need" key={id}>
              <label htmlFor={`need-${id}`}>{metric.label}{metric.monthly || id === "seats" ? "" : " a month"}{id === "payment_percent" ? " ($)" : ""}</label>
              <span><input id={`need-${id}`} inputMode="numeric" value={need[id] ? need[id].toLocaleString("en-US") : ""} onChange={(event) => change({ ...need, [id]: Math.min(Number(event.target.value.replace(/\D/g, "")), 1e12) })} />
                {used.length > 1 ? <button type="button" onClick={() => change(Object.fromEntries(Object.entries(need).filter(([key]) => key !== id)))} aria-label={`Remove ${metric.label.toLowerCase()}`}>×</button> : null}</span>
            </div>
          );
        })}
        {used.some((id) => CHOSEN.has(id)) ? (
          <div className="need"><label htmlFor="need-item">{"gpu_hours" in need ? "Machine" : "Model"}</label>
            <input id="need-item" type="text" value={item} placeholder={"gpu_hours" in need ? "Any, or H100" : "Any, or opus"} maxLength={60} onChange={(event) => { setItem(event.target.value); share(need, billing, free, event.target.value); }} /></div>
        ) : null}
        {unused.length ? (
          <div className="need"><label htmlFor="need-add">Add usage</label>
            <select id="need-add" value="" onChange={(event) => { if (event.target.value) change({ ...need, [event.target.value]: usual(event.target.value) }); }}>
              <option value="">Choose…</option>{unused.map((id) => <option key={id} value={id}>{metricById(id)!.label}</option>)}
            </select></div>
        ) : null}
        <div className="need switch" role="group" aria-label="Billing">{(["monthly", "yearly"] as const).map((value) => <button key={value} type="button" aria-pressed={billing === value} onClick={() => { setBilling(value); share(need, value, free); }}>{value === "monthly" ? "Pay monthly" : "Pay yearly"}</button>)}</div>
        <label className="need check"><input type="checkbox" checked={free} onChange={(event) => { setFree(event.target.checked); share(need, billing, event.target.checked); }} />Count free plans</label>
      </form>
      {priced.some((row) => row.result.best!.loose) && priced.some((row) => !row.result.best!.loose) ? <p className="count">Listed last: tools whose price depends on something not entered above, or whose page does not say what it covers.</p> : null}
      <p className="sr" role="status">{priced.length} of {tools.length} tools priced</p>
      {priced.length ? (
        <ol className="costs">{shown.map(({ tool, result, converted }) => {
          const best = result.best!, notes = [...new Set([...(converted ? [`Converted from ${tool.offer!.currency}`] : []), ...best.notes])];
          return (
            <li key={tool.id}>
              <Link className="vendor" href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span>{tool.name}</span></Link>
              <div className="measure"><span className="bar" style={{ width: `${most ? Math.max((best.cost / most) * 100, 0.5) : 0}%` }} aria-hidden="true" /><strong>{converted ? "≈ " : ""}{money(best.cost)}<small> a month</small></strong></div>
              <p><span>{best.product && best.product !== tool.name && best.product !== best.plan ? `${best.product} ` : ""}{best.plan}{best.lines.length > 1 || best.lines[0] && !best.lines[0].label.endsWith(" plan") ? `: ${best.lines.map((line) => `${line.label} ${money(line.amount)}`).join(" + ")}` : ""}</span>
                {notes.length ? <small>{notes.join(". ")}</small> : null}</p>
            </li>
          );
        })}</ol>
      ) : byUse.length ? null : <p className="empty">None of these tools publishes a price for this. Change what you use, or remove a line.</p>}
      {priced.length > FOLD ? <button type="button" className="button quiet" onClick={() => setOpen(!open)}>{open ? `Show the ${FOLD} cheapest` : `Show all ${priced.length}`}</button> : null}
      {byUse.length ? (
        <>
          <h3 className="rates-title">Pay as you go</h3>
          <p className="count">These charge for use, so a number of users gives no monthly cost. Add usage above to see one.</p>
          <ul className="costs">{byUse.map(({ tool }) => (
            <li key={tool.id}>
              <Link className="vendor" href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={28} /><span>{tool.name}</span></Link>
              <p><strong>{tool.use!.amount}</strong> {tool.use!.unit}</p>
              <p>{tool.use!.plans ? <small>{tool.use!.plans}</small> : null}</p>
            </li>
          ))}</ul>
        </>
      ) : null}
      {rest.length ? (
        <details className="unpriced" open={tools.length <= 4}><summary>{rest.length} {rest.length === 1 ? "tool has" : "tools have"} no figure for this</summary>
          <ul>{rest.map(({ tool, result }) => <li key={tool.id}><Link href={vendorHref(tool)}><Logo domain={tool.domain} tool={tool.name} size={20} />{tool.name}</Link> <span>{why(tool, result)}{tool.url ? <> · <a href={tool.url} target="_blank" rel="noopener noreferrer nofollow">Pricing page</a></> : null}</span></li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}
