import Link from "next/link";

import { slotFor } from "../../../lib/stack/slots";
import { inOrder, versusHref } from "../links";
import { JobIcon } from "./icons";
import { Logo } from "./logo";

type Side = { id: number; name: string; slug: string | null; domain: string | null; category: string | null; companies: number };
/** Two tools for the same job and how the companies on record split between them. */
export function Matchup({ tools, label }: { tools: [Side, Side]; label?: string }) {
  const [a, b] = tools;
  return (
    <Link className="matchup" href={versusHref(inOrder(tools))}>
      <span className="job"><JobIcon category={a.category} />{label ?? slotFor(a.category)?.label}</span>
      <span className="sides">
        <span><Logo domain={a.domain} tool={a.name} size={36} /><strong className="name">{a.name}</strong></span>
        <i aria-hidden="true">vs</i><span className="sr"> vs </span>
        <span><Logo domain={b.domain} tool={b.name} size={36} /><strong className="name">{b.name}</strong></span>
      </span>
      <Split tools={tools} />
    </Link>
  );
}
export function Split({ tools: [a, b] }: { tools: [Pick<Side, "companies">, Pick<Side, "companies">] }) {
  return (
    <span className="splitbar">
      <b>{a.companies.toLocaleString("en-US")}</b>
      <span aria-hidden="true"><i style={{ flexGrow: Math.max(a.companies, 1) }} /><i style={{ flexGrow: Math.max(b.companies, 1) }} /></span>
      <b>{b.companies.toLocaleString("en-US")}</b><span className="sr">companies on record</span>
    </span>
  );
}
