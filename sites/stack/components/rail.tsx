import Link from "next/link";

import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { withCohort } from "../links";

export const groupAnchor = (group: string) => `group-${group.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

/** Every tool category in one place, so none has to be found by scrolling. `counts` is tools per category. */
export function Rail({ counts, cohort, current }: { counts: Map<string, number>; cohort: string; current?: string }) {
  const groups = [...new Set(STACK_CATEGORIES.map((category) => category.group))]
    .map((group) => ({ group, categories: STACK_CATEGORIES.filter((category) => category.group === group && counts.has(category.id)) }))
    .filter((entry) => entry.categories.length);
  // Groups start closed so all of them fit on screen; only the one holding the current category is open.
  const open = groups.find((entry) => entry.categories.some((category) => category.id === current))?.group;
  return (
    <nav className="rail" aria-label="Tool categories">
      <h2>Tool categories</h2>
      {groups.map(({ group, categories }) => (
        <details key={group} open={group === open}>
          <summary><span>{group}</span><span className="count">{categories.length}</span></summary>
          <ul>
            {categories.map((category) => (
              <li key={category.id}>
                <Link href={withCohort(`/category/${category.id}`, cohort)} aria-current={category.id === current ? "page" : undefined}>
                  <span>{category.label}</span><span className="count">{counts.get(category.id)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </nav>
  );
}
