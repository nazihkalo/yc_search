import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import type { CompanyTool, ToolSource } from "../lib/company-tools";
import { cn } from "../lib/utils";
import { CategoryIcon } from "./category-icon";
import { VendorLogo } from "./vendor-logo";

/** "35 tools: 31 on its subprocessor list and 4 named in its privacy, security or trust pages." */
export function toolsSummary(tools: CompanyTool[]) {
  const count = (relationship: CompanyTool["relationship"]) => tools.filter((tool) => tool.relationship === relationship).length;
  const total = `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`;
  const groups = [
    [count("subprocessor"), "on its subprocessor list"],
    [count("disclosed"), "named in its privacy, security or trust pages"],
    [count("mentioned"), "mentioned on its website"],
  ].filter(([n]) => n);
  if (groups.length === 1) return `${total} ${groups[0][1]}.`;
  const parts = groups.map(([n, text]) => `${n} ${text}`);
  return `${total}: ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

function SourceLink({ source }: { source: ToolSource }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-0.5 whitespace-nowrap hover:text-foreground hover:underline"
    >
      {source.label}
      <ArrowUpRight className="size-3" aria-hidden="true" />
    </a>
  );
}

/** A company's tools by area: logo, name, what each is for and the page that says so. */
export function CompanyTools({ tools, compact = false }: { tools: CompanyTool[]; compact?: boolean }) {
  const groups = [...new Set(tools.map((tool) => tool.category.group))];
  // When one page names them all, it is linked once rather than on every row.
  const urls = new Map(tools.flatMap((tool) => tool.sources.slice(0, 1).map((source) => [source.url, source] as const)));
  const only = urls.size === 1 ? [...urls.values()][0] : null;
  return (
    <div className={compact ? "space-y-5" : "space-y-7"}>
      {only ? <p className="text-xs text-muted-foreground">Source: <SourceLink source={only} /></p> : null}
      {groups.map((group) => {
        const members = tools.filter((tool) => tool.category.group === group);
        return (
          <section key={group}>
            <h3 className="border-b border-border/60 pb-2 text-sm font-semibold text-foreground">
              {group} <span className="font-normal tabular-nums text-muted-foreground">{members.length}</span>
            </h3>
            <ul className={cn("grid gap-x-8", !compact && "md:grid-cols-2")}>
              {members.map((tool) => (
                <li key={tool.id} className="flex min-w-0 gap-3 border-b border-border/30 py-3">
                  <VendorLogo name={tool.name} domain={tool.domain} size="sm" className="mt-0.5 shadow-none" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/vendors/${tool.id}`} className="font-medium text-foreground [overflow-wrap:anywhere] hover:text-primary">
                      {tool.name}
                    </Link>
                    {tool.purpose ? (
                      <p className="text-sm leading-snug text-foreground/80 [overflow-wrap:anywhere]">{tool.purpose}</p>
                    ) : tool.quote ? (
                      <p className="line-clamp-2 text-sm leading-snug text-muted-foreground" title={tool.quote}>“{tool.quote}”</p>
                    ) : null}
                    <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                      {tool.category.key === "other" ? null : (
                        <span className="inline-flex items-center gap-1">
                          <CategoryIcon category={tool.category.key} className="size-3.5" />
                          {tool.category.label}
                        </span>
                      )}
                      {tool.location ? <span>{tool.location}</span> : null}
                      {!only && tool.sources[0] ? <SourceLink source={tool.sources[0]} /> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
