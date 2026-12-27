import Link from "next/link";

import type { Rivals } from "../../../lib/stack/tool-map";
import { slotFor } from "../../../lib/stack/slots";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { inOrder, versusHref } from "../links";
import { JobIcon } from "./icons";
import { Logo } from "./logo";

/** Rivals that rarely share a stack: companies listing both, against how many would if the two choices were unrelated. */
export function RivalList({ rows }: { rows: Rivals[] }) {
  return (
    <div className="matchups">
      {rows.map(({ tools, both, expected }) => (
        <Link key={tools.map((tool) => tool.id).join(" ")} className="matchup" href={versusHref(inOrder(tools))}>
          <span className="job"><JobIcon category={tools[0].category} />{slotFor(tools[0].category)?.label ?? STACK_CATEGORIES.find((item) => item.id === tools[0].category)?.label}</span>
          <span className="sides">
            <span><Logo domain={tools[0].domain} tool={tools[0].name} size={36} /><strong className="name">{tools[0].name}</strong></span>
            <i>or</i>
            <span><Logo domain={tools[1].domain} tool={tools[1].name} size={36} /><strong className="name">{tools[1].name}</strong></span>
          </span>
          <span className="rival-both"><span className="meter" aria-hidden="true"><span style={{ width: `${Math.min(100, (both / expected) * 100)}%` }} /></span><b>{both}</b> list both, {Math.round(expected)} expected</span>
        </Link>
      ))}
    </div>
  );
}
