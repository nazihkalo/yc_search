"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Github, Globe, Linkedin, Network, Table2, Twitter } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type {
  BreakdownOutput,
  CompanyCard,
  CompanyProfileOutput,
  CompanySetOutput,
  FounderCard,
  FounderSetOutput,
  GraphSetOutput,
  VendorBreakdownOutput,
} from "../../lib/agent/types";
import { cn } from "../../lib/utils";
import { useWorkspace } from "../dashboard/workspace-context";
import { VendorLogo } from "../vendor-logo";
import { BatchBadge, CompanyFacts, CompanyLogo, PersonAvatar, shortBatch, shortLocation } from "./entity";

const LIST_PREVIEW = 6;
const TABLE_PREVIEW = 10;

function BlockFrame({
  title,
  meta,
  actions,
  children,
}: {
  title: string;
  meta?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="my-3 overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-2.5">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
          {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

function BlockAction({ onClick, icon, children }: { onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground transition hover:border-primary/50 hover:text-primary"
    >
      {icon}
      {children}
    </button>
  );
}

function ShowMore({ hidden, expanded, onToggle }: { hidden: number; expanded: boolean; onToggle: () => void }) {
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      className="w-full border-t border-border px-3.5 py-2 text-left text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
    >
      {expanded ? "Show fewer" : `Show ${hidden} more`}
    </button>
  );
}

export function BlockSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="my-3 rounded-xl border border-dashed border-border px-3.5 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-2.5 space-y-2">
        {[72, 88, 60].map((width) => (
          <div key={width} className="h-3 animate-pulse rounded bg-muted" style={{ width: `${width}%` }} />
        ))}
      </div>
    </div>
  );
}

export function BlockError({ label, message }: { label: string; message?: string }) {
  return (
    <p role="alert" className="my-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
      {label}
      {message ? `: ${message}` : ""}
    </p>
  );
}

function useOpenCompany() {
  const workspace = useWorkspace();
  return (companyId: number) => workspace?.openCanvas({ kind: "company", companyId });
}

function FounderStack({ founders }: { founders: CompanyCard["founders"] }) {
  if (founders.length === 0) return null;
  return (
    <span className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
      <span className="flex -space-x-1.5">
        {founders.slice(0, 3).map((founder) => (
          <PersonAvatar key={founder.id} src={founder.avatarUrl} name={founder.name} className="size-5 border-card text-[8px] ring-1 ring-card" />
        ))}
      </span>
      <span className="truncate">{founders.map((founder) => founder.name).join(", ")}</span>
    </span>
  );
}

function CompanyRow({ company }: { company: CompanyCard }) {
  const open = useOpenCompany();
  return (
    <li>
      <button
        type="button"
        onClick={() => open(company.id)}
        className="group flex w-full items-start gap-3 px-3.5 py-3 text-left transition hover:bg-muted/60"
      >
        <CompanyLogo src={company.logoUrl} name={company.name} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-sm font-semibold text-foreground group-hover:text-primary">{company.name}</span>
            <CompanyFacts company={company} />
          </span>
          {company.oneLiner ? <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{company.oneLiner}</span> : null}
          {company.note ? (
            <span className="mt-1.5 block border-l-2 border-primary/60 pl-2 text-[13px] leading-snug text-foreground">{company.note}</span>
          ) : null}
          <FounderStack founders={company.founders} />
        </span>
        <ArrowUpRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
      </button>
    </li>
  );
}

function CompanyTable({ companies }: { companies: CompanyCard[] }) {
  const open = useOpenCompany();
  const hasNotes = companies.some((company) => company.note);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="px-3.5 py-2 font-medium">Company</th>
            <th scope="col" className="px-2 py-2 font-medium">Batch</th>
            <th scope="col" className="px-2 py-2 font-medium">Location</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Team</th>
            {hasNotes ? <th scope="col" className="px-3.5 py-2 font-medium">Why</th> : null}
          </tr>
        </thead>
        <tbody>
          {companies.map((company) => (
            <tr key={company.id} className="border-b border-border/60 last:border-0 hover:bg-muted/60">
              <td className="px-3.5 py-2">
                <button type="button" onClick={() => open(company.id)} className="flex items-center gap-2.5 text-left">
                  <CompanyLogo src={company.logoUrl} name={company.name} className="size-7 rounded-md" />
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground hover:text-primary">{company.name}</span>
                    {company.oneLiner ? <span className="line-clamp-1 block text-xs text-muted-foreground">{company.oneLiner}</span> : null}
                  </span>
                </button>
              </td>
              <td className="px-2 py-2"><BatchBadge batch={company.batch} /></td>
              <td className="whitespace-nowrap px-2 py-2 text-xs text-muted-foreground">{shortLocation(company.location) ?? "—"}</td>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-muted-foreground">{company.teamSize ?? "—"}</td>
              {hasNotes ? <td className="px-3.5 py-2 text-xs text-foreground">{company.note ?? ""}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CompanySetBlock({ output }: { output: CompanySetOutput }) {
  const workspace = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  const preview = output.layout === "table" ? TABLE_PREVIEW : LIST_PREVIEW;
  const visible = expanded ? output.companies : output.companies.slice(0, preview);
  const count = output.companies.length;
  const openIn = (view: "table" | "graph") =>
    workspace?.openCanvas({ kind: "companies", title: output.title, companies: output.companies, view });

  return (
    <BlockFrame
      title={output.title}
      meta={`${count} ${count === 1 ? "company" : "companies"}`}
      actions={
        count > 1 && !workspace?.detached ? (
          <>
            <BlockAction onClick={() => openIn("table")} icon={<Table2 aria-hidden="true" className="size-3.5" />}>Table</BlockAction>
            <BlockAction onClick={() => openIn("graph")} icon={<Network aria-hidden="true" className="size-3.5" />}>Map</BlockAction>
          </>
        ) : null
      }
    >
      {output.layout === "table" ? (
        <CompanyTable companies={visible} />
      ) : (
        <ul className="divide-y divide-border">
          {visible.map((company) => (
            <CompanyRow key={company.id} company={company} />
          ))}
        </ul>
      )}
      <ShowMore hidden={count - preview} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
    </BlockFrame>
  );
}

function SocialLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      title={label}
      className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
    >
      {children}
    </a>
  );
}

export function FounderTile({ founder }: { founder: FounderCard }) {
  const open = useOpenCompany();
  const background = [...founder.previousCompanies.map((name) => `ex-${name}`), ...founder.education].slice(0, 4);
  const location = shortLocation(founder.company.location);
  return (
    <li className="flex gap-3 px-3.5 py-3">
      <PersonAvatar src={founder.avatarUrl} name={founder.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <a
              href={`/founders/${founder.id}`}
              target="_blank"
              rel="noreferrer"
              className="block truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
            >
              {founder.name}
            </a>
            {founder.title || founder.isActive === false ? (
              <p className="truncate text-xs text-muted-foreground">
                {[founder.title, founder.isActive === false ? "former founder" : null].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>
          <div className="-mr-1.5 -mt-1 flex shrink-0">
            <SocialLink href={founder.linkedinUrl} label={`${founder.name} on LinkedIn`}><Linkedin className="size-3.5" /></SocialLink>
            <SocialLink href={founder.twitterUrl} label={`${founder.name} on X`}><Twitter className="size-3.5" /></SocialLink>
            <SocialLink href={founder.githubUrl} label={`${founder.name} on GitHub`}><Github className="size-3.5" /></SocialLink>
            <SocialLink href={founder.siteUrl} label={`${founder.name}'s website`}><Globe className="size-3.5" /></SocialLink>
          </div>
        </div>
        <button
          type="button"
          onClick={() => open(founder.company.id)}
          className="mt-1.5 flex max-w-full items-center gap-2 rounded-md border border-border bg-background py-1 pl-1 pr-2 text-left text-xs transition hover:border-primary/50"
        >
          <CompanyLogo src={founder.company.logoUrl} name={founder.company.name} className="size-5 rounded" />
          <span className="truncate font-medium text-foreground">{founder.company.name}</span>
          <BatchBadge batch={founder.company.batch} />
          {location ? <span className="truncate text-muted-foreground">{location}</span> : null}
        </button>
        {founder.note ? (
          <p className="mt-1.5 border-l-2 border-primary/60 pl-2 text-[13px] leading-snug text-foreground">{founder.note}</p>
        ) : founder.bio ? (
          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{founder.bio}</p>
        ) : null}
        {background.length > 0 || founder.githubFollowers ? (
          <p className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
            {background.map((item) => (
              <span key={item} className="rounded border border-border px-1.5 py-px">{item}</span>
            ))}
            {founder.githubFollowers ? (
              <span className="rounded border border-border px-1.5 py-px">{founder.githubFollowers.toLocaleString("en-US")} GitHub followers</span>
            ) : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function FounderSetBlock({ output }: { output: FounderSetOutput }) {
  const workspace = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  const count = output.founders.length;
  const visible = expanded ? output.founders : output.founders.slice(0, LIST_PREVIEW);
  return (
    <BlockFrame
      title={output.title}
      meta={`${count} ${count === 1 ? "founder" : "founders"}`}
      actions={
        count > LIST_PREVIEW && !workspace?.detached ? (
          <BlockAction
            onClick={() => workspace?.openCanvas({ kind: "founders", title: output.title, founders: output.founders })}
            icon={<Table2 aria-hidden="true" className="size-3.5" />}
          >
            Open all
          </BlockAction>
        ) : null
      }
    >
      <ul className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0 [&>li]:border-border sm:[&>li:nth-child(n+3)]:border-t sm:[&>li:nth-child(odd)]:border-r">
        {visible.map((founder) => (
          <FounderTile key={founder.id} founder={founder} />
        ))}
      </ul>
      <ShowMore hidden={count - LIST_PREVIEW} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
    </BlockFrame>
  );
}

function tickLabel(dimension: BreakdownOutput["dimension"], label: string) {
  return dimension === "batch" ? (shortBatch(label) ?? label) : label;
}

function TrendChart({ output }: { output: BreakdownOutput }) {
  return (
    <div className="h-56 w-full px-2 pb-1 pt-3">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={output.rows} margin={{ top: 6, right: 14, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.7} />
          <XAxis
            dataKey="label"
            tickFormatter={(label: string) => tickLabel(output.dimension, label)}
            minTickGap={18}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }}
            formatter={(value) => [Number(value).toLocaleString("en-US"), "Companies"]}
            contentStyle={{
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--popover)",
              color: "var(--foreground)",
              fontSize: 12,
            }}
            labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
            itemStyle={{ color: "var(--foreground)" }}
          />
          <Line
            type="monotone"
            dataKey="count"
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={output.rows.length <= 16 ? { r: 3, fill: "var(--chart-1)", stroke: "var(--card)", strokeWidth: 2 } : false}
            activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars: label, bar on a shared scale, exact count. */
function RankedBars({ rows }: { rows: Array<{ label: string; count: number; share?: number; lead?: React.ReactNode }> }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="space-y-1.5 px-3.5 py-3">
      {rows.map((row) => (
        <li
          key={row.label}
          title={row.share !== undefined ? `${row.label}: ${row.count.toLocaleString("en-US")} (${(row.share * 100).toFixed(1)}%)` : undefined}
          className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3rem] items-center gap-3 text-xs"
        >
          <span className="flex min-w-0 items-center gap-2 text-foreground">
            {row.lead}
            <span className="truncate">{row.label}</span>
          </span>
          <span className="h-2 rounded-r bg-muted/60">
            <span className="block h-2 min-w-[3px] rounded-r bg-[var(--chart-1)]" style={{ width: `${(row.count / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-muted-foreground">{row.count.toLocaleString("en-US")}</span>
        </li>
      ))}
    </ul>
  );
}

export function BreakdownBlock({ output }: { output: BreakdownOutput }) {
  const [asTable, setAsTable] = useState(false);
  const isTrend = output.chart === "line" && output.rows.length > 2;
  return (
    <BlockFrame
      title={output.title}
      meta={`${output.totalCompanies.toLocaleString("en-US")} companies`}
      actions={
        isTrend ? (
          <BlockAction onClick={() => setAsTable((value) => !value)} icon={<Table2 aria-hidden="true" className="size-3.5" />}>
            {asTable ? "Chart" : "Table"}
          </BlockAction>
        ) : null
      }
    >
      {output.rows.length === 0 ? (
        <p className="px-3.5 py-4 text-sm text-muted-foreground">No companies match these filters.</p>
      ) : isTrend && !asTable ? (
        <TrendChart output={output} />
      ) : (
        <RankedBars rows={output.rows} />
      )}
    </BlockFrame>
  );
}

export function VendorBlock({ output }: { output: VendorBreakdownOutput }) {
  return (
    <BlockFrame title={output.title} meta={`Across ${output.totalCompanies.toLocaleString("en-US")} companies with vendor data`}>
      {output.vendors.length === 0 ? (
        <p className="px-3.5 py-4 text-sm text-muted-foreground">No vendor data for these companies yet.</p>
      ) : (
        <RankedBars
          rows={output.vendors.map((vendor) => ({
            label: vendor.name,
            count: vendor.companyCount,
            lead: <VendorLogo name={vendor.name} domain={vendor.domain} size="sm" className="size-5 rounded text-[9px] shadow-none" />,
          }))}
        />
      )}
    </BlockFrame>
  );
}

export function GraphBlock({ output, autoOpen }: { output: GraphSetOutput; autoOpen: boolean }) {
  const workspace = useWorkspace();
  const openCanvas = workspace?.detached ? undefined : workspace?.openCanvas;
  const opened = useRef(false);
  const count = output.companyIds.length;

  // Open the map as soon as the agent produces it, but not when reloading an old thread.
  useEffect(() => {
    if (!autoOpen || opened.current || !openCanvas || count === 0) return;
    opened.current = true;
    openCanvas({ kind: "companies", title: output.title, companies: output.companies, view: "graph" });
  }, [autoOpen, openCanvas, count, output]);

  return (
    <BlockFrame
      title={output.title}
      meta={`Similarity map of ${count} ${count === 1 ? "company" : "companies"}`}
      actions={openCanvas ? (
        <BlockAction
          onClick={() => openCanvas({ kind: "companies", title: output.title, companies: output.companies, view: "graph" })}
          icon={<Network aria-hidden="true" className="size-3.5" />}
        >
          Open map
        </BlockAction>
      ) : null}
    >
      <p className="flex flex-wrap gap-1.5 px-3.5 py-3">
        {output.companies.slice(0, 14).map((company) => (
          <span key={company.id} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background py-0.5 pl-0.5 pr-2 text-xs text-foreground">
            <CompanyLogo src={company.logoUrl} name={company.name} className="size-4 rounded" />
            {company.name}
          </span>
        ))}
        {count > 14 ? <span className="self-center text-xs text-muted-foreground">and {count - 14} more</span> : null}
      </p>
    </BlockFrame>
  );
}

export function CompanyProfileBlock({ output }: { output: CompanyProfileOutput }) {
  const workspace = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  if (!output.found) {
    return <BlockError label={`No company matches "${output.lookup}"`} />;
  }
  const { company, founders, vendors, similar } = output;
  const description = company.longDescription?.trim();
  return (
    <section className="my-3 overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex items-start gap-3.5 px-4 py-4">
        <CompanyLogo src={company.logoUrl} name={company.name} className="size-14 rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-2xl leading-tight text-foreground">{company.name}</h3>
            <BlockAction
              onClick={() => workspace?.openCanvas({ kind: "company", companyId: company.id })}
              icon={<ArrowUpRight aria-hidden="true" className="size-3.5" />}
            >
              Full profile
            </BlockAction>
          </div>
          {company.oneLiner ? <p className="mt-0.5 text-sm text-muted-foreground">{company.oneLiner}</p> : null}
          <CompanyFacts company={company} className="mt-2" />
        </div>
      </header>

      {description ? (
        <div className="border-t border-border px-4 py-3">
          <p className={cn("whitespace-pre-line text-sm leading-relaxed text-foreground", !expanded && "line-clamp-4")}>{description}</p>
          {description.length > 320 ? (
            <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-1 text-xs font-medium text-primary">
              {expanded ? "Show less" : "Read more"}
            </button>
          ) : null}
        </div>
      ) : null}

      {founders.length > 0 ? (
        <div className="border-t border-border">
          <h4 className="px-4 pt-3 text-xs font-medium text-muted-foreground">Founders</h4>
          <ul className="grid sm:grid-cols-2">
            {founders.map((founder) => (
              <li key={founder.id} className="flex items-center gap-2.5 px-4 py-2.5">
                <PersonAvatar src={founder.avatarUrl} name={founder.name} className="size-9" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{founder.name}</p>
                  {founder.title ? <p className="truncate text-xs text-muted-foreground">{founder.title}</p> : null}
                </div>
                <div className="flex shrink-0">
                  <SocialLink href={founder.linkedinUrl} label={`${founder.name} on LinkedIn`}><Linkedin className="size-3.5" /></SocialLink>
                  <SocialLink href={founder.githubUrl} label={`${founder.name} on GitHub`}><Github className="size-3.5" /></SocialLink>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {company.links.length > 0 || vendors.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 border-t border-border px-4 py-3">
          {company.links.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition hover:border-primary/50 hover:text-primary"
            >
              {link.label}
              <ArrowUpRight aria-hidden="true" className="size-3" />
            </a>
          ))}
          {vendors.slice(0, 8).map((vendor) => (
            <span key={vendor.name} className="inline-flex items-center rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground" title={`Uses ${vendor.name} (${vendor.category})`}>
              {vendor.name}
            </span>
          ))}
        </div>
      ) : null}

      {similar.length > 0 ? (
        <div className="border-t border-border px-4 py-3">
          <h4 className="text-xs font-medium text-muted-foreground">Similar companies</h4>
          <p className="mt-2 flex flex-wrap gap-1.5">
            {similar.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.oneLiner ?? undefined}
                onClick={() => workspace?.openCanvas({ kind: "company", companyId: item.id })}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background py-0.5 pl-0.5 pr-2 text-xs text-foreground transition hover:border-primary/50"
              >
                <CompanyLogo src={item.logoUrl} name={item.name} className="size-5 rounded" />
                {item.name}
                <BatchBadge batch={item.batch} />
              </button>
            ))}
          </p>
        </div>
      ) : null}
    </section>
  );
}
