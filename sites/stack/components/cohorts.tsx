import Link from "next/link";

import type { Cohort } from "../../../lib/stack/queries";
import { withCohort } from "../links";

/** Narrows every count on the page to one group of companies. */
export function Cohorts({ cohorts, current, path }: { cohorts: Cohort[]; current: string; path: string }) {
  return (
    <nav className="cohorts" aria-label="Company group">
      {cohorts.map((cohort) => (
        <Link key={cohort.id} href={withCohort(path, cohort.id)} scroll={false} aria-current={cohort.id === current ? "true" : undefined}>
          {cohort.label} <span>{cohort.companies.toLocaleString("en-US")}</span>
        </Link>
      ))}
    </nav>
  );
}
