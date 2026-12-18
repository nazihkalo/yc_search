import Link from "next/link";

import type { Cohort } from "../../../lib/stack/queries";
import { withCohort } from "../links";

/** Narrows every count on the page to one group of companies: a list they are on, or what they do. */
export function Cohorts({ cohorts, current, path }: { cohorts: Cohort[]; current: string; path: string }) {
  const row = (label: string, items: Cohort[], wrap = false) => items.length ? (
    <nav className={wrap ? "cohorts wrap" : "cohorts"} aria-label={label}>
      <span className="axis">{label}</span>
      {/* The selected group leads, so it is in view where the row scrolls. */}
      {[...items].sort((a, b) => Number(b.id === "all") - Number(a.id === "all") || Number(b.id === current) - Number(a.id === current)).map((cohort) => (
        <Link key={cohort.id} href={withCohort(path, cohort.id === current && cohort.id !== "all" ? "all" : cohort.id)} scroll={false} aria-current={cohort.id === current ? "true" : undefined}>
          {cohort.label} <span>{cohort.companies.toLocaleString("en-US")}</span>
        </Link>
      ))}
    </nav>
  ) : null;
  return (
    <>
      {row("Listed in", cohorts.filter((cohort) => cohort.kind === "list"))}
      {/* A tool sector is reached from its category page, so it only appears while selected. */}
      {row("Sector", cohorts.filter((cohort) => cohort.kind === "sector" || (cohort.kind === "tool" && cohort.id === current)), true)}
    </>
  );
}
