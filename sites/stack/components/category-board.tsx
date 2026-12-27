import Link from "next/link";

import { plural } from "../links";
import { JobIcon } from "./icons";
import { Logo } from "./logo";
import { groupAnchor } from "./rail";

type Tool = { id: number; name: string; domain: string | null; companies: number };
export type BoardArea = { area: string; note?: string; rows: { category: string; href: string; label: string; count?: number; line: string; tools: Tool[] }[] };
const LOGOS = 5;

/** Every category as one row under its area: what it is, a line about it, and the logos that lead it. */
export function CategoryBoard({ areas }: { areas: BoardArea[] }) {
  const shown = areas.filter((item) => item.rows.length);
  return (
    <>
      <nav className="jump" aria-label="Category groups">{shown.map(({ area }) => <a key={area} href={`#${groupAnchor(area)}`}>{area}</a>)}</nav>
      <div className="board">
        {shown.map(({ area, note, rows }) => (
          <section key={area} id={groupAnchor(area)}>
            <h2>{area} {note ? <span>{note}</span> : null}</h2>
            <ul>{rows.map((row) => (
              <li key={row.category}>
                <Link href={row.href}>
                  <JobIcon category={row.category} size={20} />
                  <span className="what"><span><strong>{row.label}</strong>{row.count === undefined ? null : <span className="count" title={plural(row.count, "tool")}> {row.count}<span className="sr"> tools</span></span>}</span><small>{row.line}</small></span>
                  <span className="logos" aria-hidden="true">{row.tools.slice(0, LOGOS).map((tool) => <span key={tool.id} title={`${tool.name}: ${plural(tool.companies, "company", "companies")}`}><Logo domain={tool.domain} tool={tool.name} size={24} /></span>)}</span>
                </Link>
              </li>
            ))}</ul>
          </section>
        ))}
      </div>
    </>
  );
}
