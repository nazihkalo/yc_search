"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Network, Table2, X } from "lucide-react";

import type { CanvasView, CompanyCard } from "../../lib/agent/types";
import { cn } from "../../lib/utils";
import { CompanyDetailPanel } from "../dashboard/company-detail-panel";
import { useWorkspace } from "../dashboard/workspace-context";
import { CompaniesForceGraphTab } from "../graph/companies-force-graph-lazy";
import { FounderTile } from "./blocks";
import { BatchBadge, CompanyLogo, shortLocation } from "./entity";

type SortKey = "rank" | "name" | "batch" | "location" | "team";

function batchOrder(batch: string | null) {
  const match = batch?.match(/^(Winter|Spring|Summer|Fall)\s+(\d{4})$/i);
  if (!match) return -1;
  return Number(match[2]) * 4 + ({ winter: 0, spring: 1, summer: 2, fall: 3 }[match[1].toLowerCase()] ?? 0);
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  align,
}: {
  label: string;
  column: SortKey;
  sort: { key: SortKey; desc: boolean };
  onSort: (key: SortKey) => void;
  align?: "right";
}) {
  const active = sort.key === column;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
      className={cn("sticky top-0 z-10 bg-background px-3 py-2 font-medium", align === "right" && "text-right")}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn("inline-flex items-center gap-1 transition hover:text-foreground", active ? "text-foreground" : "text-muted-foreground")}
      >
        {label}
        {active ? sort.desc ? <ArrowDown aria-hidden="true" className="size-3" /> : <ArrowUp aria-hidden="true" className="size-3" /> : null}
      </button>
    </th>
  );
}

function CompaniesTable({ companies, onOpen }: { companies: CompanyCard[]; onOpen: (id: number) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "rank", desc: false });
  const hasNotes = companies.some((company) => company.note);

  const rows = useMemo(() => {
    if (sort.key === "rank") return companies;
    const compare: Record<Exclude<SortKey, "rank">, (a: CompanyCard, b: CompanyCard) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      batch: (a, b) => batchOrder(a.batch) - batchOrder(b.batch),
      location: (a, b) => (a.location ?? "~").localeCompare(b.location ?? "~"),
      team: (a, b) => (a.teamSize ?? -1) - (b.teamSize ?? -1),
    };
    const sorted = [...companies].sort(compare[sort.key]);
    return sort.desc ? sorted.reverse() : sorted;
  }, [companies, sort]);

  const onSort = (key: SortKey) =>
    setSort((current) =>
      current.key !== key ? { key, desc: key === "batch" || key === "team" } : current.desc === (key === "batch" || key === "team") ? { key, desc: !current.desc } : { key: "rank", desc: false },
    );

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs">
            <SortHeader label="Company" column="name" sort={sort} onSort={onSort} />
            <SortHeader label="Batch" column="batch" sort={sort} onSort={onSort} />
            <SortHeader label="Location" column="location" sort={sort} onSort={onSort} />
            <SortHeader label="Team" column="team" sort={sort} onSort={onSort} align="right" />
            <th scope="col" className="sticky top-0 z-10 bg-background px-3 py-2 font-medium text-muted-foreground">Founders</th>
            {hasNotes ? <th scope="col" className="sticky top-0 z-10 bg-background px-3 py-2 font-medium text-muted-foreground">Why</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((company) => (
            <tr
              key={company.id}
              onClick={() => onOpen(company.id)}
              className="cursor-pointer border-b border-border/60 align-top transition hover:bg-muted/60"
            >
              <td className="px-3 py-2.5">
                <button type="button" onClick={() => onOpen(company.id)} className="flex items-start gap-2.5 text-left">
                  <CompanyLogo src={company.logoUrl} name={company.name} className="size-8 rounded-md" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      {company.name}
                      {company.isHiring ? <span title="Hiring" className="size-1.5 rounded-full bg-emerald-500" /> : null}
                    </span>
                    {company.oneLiner ? <span className="line-clamp-2 block text-xs text-muted-foreground">{company.oneLiner}</span> : null}
                  </span>
                </button>
              </td>
              <td className="px-3 py-2.5"><BatchBadge batch={company.batch} /></td>
              <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">{shortLocation(company.location) ?? "—"}</td>
              <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground">{company.teamSize ?? "—"}</td>
              <td className="px-3 py-2.5 text-xs text-muted-foreground">{company.founders.map((founder) => founder.name).join(", ") || "—"}</td>
              {hasNotes ? <td className="px-3 py-2.5 text-xs text-foreground">{company.note ?? ""}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ViewSwitch({ view, onChange }: { view: "table" | "graph"; onChange: (view: "table" | "graph") => void }) {
  const options = [
    { value: "table" as const, label: "Table", icon: <Table2 aria-hidden="true" className="size-3.5" /> },
    { value: "graph" as const, label: "Map", icon: <Network aria-hidden="true" className="size-3.5" /> },
  ];
  return (
    <div role="group" aria-label="View" className="inline-flex rounded-md border border-border p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={view === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "inline-flex h-6 items-center gap-1.5 rounded px-2 text-xs font-medium transition",
            view === option.value ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Right-hand pane content for something sent from the chat. */
export function ResultCanvas({ view }: { view: CanvasView }) {
  const workspace = useWorkspace();
  const openCompany = (companyId: number) => workspace?.openCanvas({ kind: "company", companyId });
  const back = () => workspace?.closeCanvas();
  const hasParent = (workspace?.canvasDepth ?? 0) > 1;

  if (view.kind === "company") {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <CompanyDetailPanel companyId={view.companyId} onClose={back} />
      </div>
    );
  }

  const count = view.kind === "companies" ? view.companies.length : view.founders.length;
  const noun = view.kind === "companies" ? (count === 1 ? "company" : "companies") : count === 1 ? "founder" : "founders";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5">
        <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">{view.title}</h2>
          <p className="text-xs text-muted-foreground">{count} {noun} from the chat</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {view.kind === "companies" ? (
            <ViewSwitch view={view.view} onChange={(next) => workspace?.openCanvas({ ...view, view: next })} />
          ) : null}
          <button
            type="button"
            onClick={back}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            {hasParent ? <ArrowLeft aria-hidden="true" className="size-3.5" /> : <X aria-hidden="true" className="size-3.5" />}
            {hasParent ? "Back" : "Browse all"}
          </button>
        </div>
      </div>

      {view.kind === "founders" ? (
        <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
          {view.founders.map((founder) => (
            <FounderTile key={founder.id} founder={founder} />
          ))}
        </ul>
      ) : view.view === "graph" ? (
        <div className="min-h-0 flex-1">
          <CompaniesForceGraphTab
            baseQueryString={`ids=${view.companies.map((company) => company.id).join(",")}`}
            returnToPath="/dashboard"
            onNodeClick={(node) => openCompany(node.id)}
          />
        </div>
      ) : (
        <CompaniesTable companies={view.companies} onOpen={openCompany} />
      )}
    </div>
  );
}
