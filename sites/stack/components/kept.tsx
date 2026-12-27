import Link from "next/link";

import type { Kept, KeptRates } from "../../../lib/stack/kept";

export const keptShare = (row: { listed: number; kept: number }) => `${Math.round((row.kept / row.listed) * 100)}%`;

/** How many companies that listed a tool about two years ago still have it, beside the usual share. */
export function KeptSection({ name, row, all, moves }: { name: string; row: Kept; all: KeptRates["all"]; moves: boolean }) {
  return (
    <section className="block kept" id="kept">
      <h2>Do companies keep {name}?</h2>
      <p className="lede"><strong>{row.kept} of {row.listed}</strong> companies that listed {name} about two years ago still do.{moves ? <> <a href="#moves">See who moved</a></> : null}</p>
      <dl>
        {([[name, row], ["All tools", all]] as const).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd><span className="meter" aria-hidden="true"><span style={{ width: keptShare(value) }} /></span><b>{keptShare(value)}</b></dd></div>
        ))}
      </dl>
      <p className="caveat">From archived copies of companies’ published vendor lists. A company can keep using a tool it no longer lists{row.listed < 25 ? ", and few companies are counted here, so read this as a hint" : ""}. <Link href="/method#kept">How this is worked out</Link></p>
    </section>
  );
}
