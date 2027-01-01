"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import type { ExploreCompanyDetail } from "../../lib/explore";
import { askable } from "../../lib/explore-ask";
import { type Company, countBy, type ListKey, noFilters, sortCompanies, valueLabel } from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { CategoryIcon } from "../category-icon";
import { VendorLogo } from "../vendor-logo";
import { CompanyBadges } from "./company-list";
import { buttonClass, fmt, Mark, pillClass, useExplore } from "./shared";

const TOOLS_PER_CATEGORY = 6;
const SIMILAR = 5;

/** One company beside the list, with the way to the next. */
export function CompanyPanel({ onClose }: { onClose: () => void }) {
  const { data, state, selection, update } = useExplore();
  const company = state.company === null ? undefined : data.byId.get(state.company);
  const order = company ? sortCompanies(selection.matches, state.sort) : [];
  const position = company ? order.indexOf(company) : -1;
  const step = (by: number) => update((current) => ({ ...current, company: order[position + by].id }), { replace: true });
  return (
    <Dialog.Root open={Boolean(company)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        {company ? (
          <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-background outline-none sm:w-[30rem]">
            <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 sm:px-6">
              <Dialog.Close className={buttonClass}><X aria-hidden="true" className="size-4" />Close</Dialog.Close>
              <span className="flex-1 text-center text-[13px] tabular-nums text-muted-foreground">
                {position >= 0 ? `${fmt(position + 1)} of ${fmt(order.length)}` : ""}
              </span>
              {position >= 0 ? (
                <>
                  <button type="button" aria-label="Previous company" disabled={position === 0} onClick={() => step(-1)} className={cn(buttonClass, "w-9 px-0")}><ChevronLeft aria-hidden="true" className="size-4" /></button>
                  <button type="button" aria-label="Next company" disabled={position === order.length - 1} onClick={() => step(1)} className={cn(buttonClass, "w-9 px-0")}><ChevronRight aria-hidden="true" className="size-4" /></button>
                </>
              ) : null}
            </div>
            {/* Keyed, so the next company starts at the top with its own details. */}
            <div key={company.id} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-10 pt-5 sm:px-6">
              <Profile company={company} />
            </div>
          </Dialog.Content>
        ) : null}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Profile({ company }: { company: Company }) {
  const { data, update, openCompany } = useExplore();
  const [detail, setDetail] = useState<ExploreCompanyDetail | "failed" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/explore/company/${company.id}`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<ExploreCompanyDetail>) : Promise.reject(new Error(String(response.status)))))
      .then(setDetail)
      .catch(() => { if (!controller.signal.aborted) setDetail("failed"); });
    return () => controller.abort();
  }, [company.id]);

  /** Every company with this one thing, whatever was filtered before. */
  const only = (key: ListKey, value: number) =>
    update((current) => ({ ...current, view: "list", company: null, filters: { ...noFilters(), [key]: [value] } }));
  const loaded = detail === "failed" ? null : detail;
  const facts: [string, string][] = [
    ["Batch", data.batches[company.batch] ?? "Unknown"],
    ["Industry", [data.industries[company.industry], company.sub >= 0 ? valueLabel(data, "sub", company.sub) : ""].filter(Boolean).join(", ") || "Unknown"],
    ["Team", company.team > 0 ? fmt(company.team) : "Unknown"],
    ["Location", [...company.places.map((place) => data.places[place]), company.remote === 2 ? "Fully remote" : company.remote === 1 ? "Remote friendly" : ""].filter(Boolean).join(", ") || "Unknown"],
  ];
  const tools = data.categories
    .map(([key, label]) => ({ key, label, tools: company.tools.filter((tool) => data.tools[tool].category === key) }))
    .filter((category) => category.tools.length > 0);
  const tagCounts = countBy(data.companies, "tag");
  const similar = (loaded?.similar ?? []).flatMap((id) => data.byId.get(id) ?? []).slice(0, SIMILAR);

  return (
    <>
      <div {...askable("company", company.id)} className="flex items-center gap-4">
        <Mark id={company.id} name={company.name} className="size-15 rounded-xl" />
        <div className="min-w-0">
          <Dialog.Title className="break-words font-display text-4xl leading-none">{company.name}</Dialog.Title>
          <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden"><CompanyBadges company={company} /></div>
        </div>
      </div>
      <p className="mt-4 text-base">{company.oneLiner}</p>
      <dl className="mt-4 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <Link href={`/companies/${company.id}`} prefetch={false} className="mt-5 inline-flex h-9 items-center rounded-lg bg-foreground px-3.5 text-sm font-medium text-background transition hover:bg-primary hover:text-primary-foreground">
        Open full profile
      </Link>

      {detail === "failed" ? <p className="mt-6 text-sm text-muted-foreground">The description and founders did not load. The full profile has them.</p> : null}
      {detail === null ? <div aria-hidden="true" className="mt-7 h-24 animate-pulse rounded-lg bg-muted" /> : null}
      {loaded?.description ? <Section title="What they do"><p className="whitespace-pre-line text-sm leading-relaxed">{loaded.description}</p></Section> : null}
      {loaded && loaded.founders.length > 0 ? (
        <Section title="Founders">
          <ul className="space-y-1.5 text-sm">
            {loaded.founders.map((founder) => (
              <li key={founder.id} className="grid grid-cols-2 gap-3">
                <Link href={`/founders/${founder.id}`} prefetch={false} className="underline-offset-4 hover:underline">{founder.name}</Link>
                <span className="text-muted-foreground">{founder.title ?? "Founder"}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {tools.length > 0 ? (
        <Section title="Tools they use">
          <div className="space-y-3">
            {tools.map((category) => (
              <div key={category.key}>
                <h4 className="mb-1.5 flex items-center gap-1.5 text-[13px] text-muted-foreground"><CategoryIcon category={category.key} className="size-3.5" />{category.label}</h4>
                <div className="flex flex-wrap items-center gap-1.5">
                  {category.tools.slice(0, TOOLS_PER_CATEGORY).map((tool) => (
                    <button key={tool} type="button" {...askable("tool", tool)} title={`YC companies that use ${data.tools[tool].name}`} onClick={() => only("tool", tool)} className={pillClass}>
                      <span aria-hidden="true"><VendorLogo name={data.tools[tool].name} domain={data.tools[tool].domain} size="xs" /></span>
                      {data.tools[tool].name}
                    </button>
                  ))}
                  {category.tools.length > TOOLS_PER_CATEGORY ? <span className="text-[13px] text-muted-foreground">and {category.tools.length - TOOLS_PER_CATEGORY} more</span> : null}
                </div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
      {company.batch >= 0 || company.tags.length > 0 ? (
        <Section title="See more like this">
          <div className="flex flex-wrap gap-1.5">
            {company.batch >= 0 ? <button type="button" {...askable("batch", company.batch)} onClick={() => only("batch", company.batch)} className={pillClass}>{data.batches[company.batch]} batch</button> : null}
            {company.tags.slice(0, 8).map((tag) => (
              <button key={tag} type="button" {...askable("tag", tag)} onClick={() => only("tag", tag)} className={pillClass}>
                {data.tags[tag]} <span className="text-muted-foreground">{fmt(tagCounts.get(tag) ?? 0)}</span>
              </button>
            ))}
          </div>
        </Section>
      ) : null}
      {similar.length > 0 ? (
        <Section title="Similar companies">
          <ul>
            {similar.map((other) => (
              <li key={other.id} className="border-t border-border first:border-0">
                <button type="button" {...askable("company", other.id)} onClick={() => openCompany(other.id)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted">
                  <Mark id={other.id} name={other.name} className="size-9 rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">{other.name}<CompanyBadges company={other} /></span>
                    <span className="block truncate text-[13px] text-muted-foreground">{other.oneLiner}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-7"><h3 className="mb-2 text-sm font-semibold">{title}</h3>{children}</section>;
}
