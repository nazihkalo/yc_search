import Link from "next/link";

import { groupParams, type Group } from "../../../lib/stack/finder";
import { ANYONE, peerParams, PEERS, peersOf } from "../../../lib/stack/peers";
import type { Cohort } from "../../../lib/stack/queries";
import { PeerIcon } from "./icons";

/** Whose stack to look at, one tap each. Every other sector and list is folded behind "More". */
export function PeerPicker({ group, cohorts, href, label = "Whose stack" }: { group: Group; cohorts: Cohort[]; href: (params: URLSearchParams) => string; label?: string }) {
  const current = peersOf(group), present = new Set(cohorts.map((cohort) => cohort.id));
  const offered = PEERS.filter(({ group: { sector, list } }) => (!sector || present.has(sector)) && (!list || present.has(list)));
  const taken = new Set(PEERS.flatMap(({ group: { sector, list } }) => [sector, list]));
  const rest = cohorts.filter((cohort) => cohort.id !== "all" && cohort.kind !== "tool" && !taken.has(cohort.id));
  const custom = current ? null : rest.find((cohort) => cohort.id === (group.sector || group.list));
  const to = (value: Group) => href(peerParams(value));
  return (
    <nav className="peers" aria-label={label}>
      {offered.map((peers) => <Link key={peers.id} href={to(peers.group)} scroll={false} aria-current={peers === current ? "true" : undefined}><PeerIcon id={peers.id} />{peers.label}</Link>)}
      {current ? null : <Link href={href(groupParams(group))} scroll={false} aria-current="true"><PeerIcon id="custom" />{custom?.label ?? "Your group"}</Link>}
      {rest.length ? (
        <details key={to(group)}>
          <summary>More</summary>
          <div>{(["sector", "list"] as const).map((kind) => (
            <section key={kind}><h3>{kind === "sector" ? "By sector" : "By investor"}</h3>
              <ul>{rest.filter((cohort) => cohort.kind === kind).map((cohort) => <li key={cohort.id}><Link scroll={false} href={to({ ...ANYONE, [kind]: cohort.id })}>{cohort.label}</Link></li>)}</ul></section>
          ))}</div>
        </details>
      ) : null}
    </nav>
  );
}
