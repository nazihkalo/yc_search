"use client";

import { useState } from "react";
import Link from "next/link";

import { askable } from "../../lib/explore-ask";
import { ACTIVE, type Company, type ExploreData, sortCompanies, STATUSES, waysOut } from "../../lib/explore-data";
import { Badge } from "../ui/badge";
import { buttonClass, fmt, Mark, pillClass, plural, useExplore } from "./shared";

const PAGE = 40;

export const placeOf = (data: ExploreData, company: Company) =>
  company.places.length > 0 ? data.places[company.places[0]] : company.remote === 2 ? "Remote" : "";

export function CompanyBadges({ company }: { company: Company }) {
  return (
    <>
      {company.hiring ? <Badge variant="success" className="rounded-full px-2 py-0.5">Hiring</Badge> : null}
      {company.status !== ACTIVE ? <Badge variant="secondary" className="rounded-full px-2 py-0.5">{STATUSES[company.status].short}</Badge> : null}
    </>
  );
}

export function CompanyList() {
  const { data, state, selection, openCompany } = useExplore();
  const [shown, setShown] = useState(PAGE);
  const companies = sortCompanies(selection.matches, state.sort);
  if (companies.length === 0) return <NoMatch />;
  return (
    <>
      <ul>
        {companies.slice(0, shown).map((company) => {
          const place = placeOf(data, company);
          const team = company.team > 0 ? plural(company.team, "person", "people") : "";
          const batch = data.batches[company.batch] ?? "";
          return (
            <li key={company.id} className="border-b border-border">
              <Link
                href={`/companies/${company.id}`}
                prefetch={false}
                {...askable("company", company.id)}
                // A link that can be dragged starts a drag where a phone should see a hold.
                draggable={false}
                onClick={(event) => {
                  // A click opens the panel; a new tab or window still gets the full page.
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  openCompany(company.id);
                }}
                className="-mx-2 grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3.5 rounded-md px-2 py-3 transition-colors hover:bg-muted @2xl:items-center @2xl:grid-cols-[2.5rem_minmax(0,1fr)_7.5rem] @5xl:grid-cols-[2.5rem_minmax(0,1fr)_7.5rem_8.5rem]"
              >
                <Mark id={company.id} name={company.name} className="size-10 rounded-lg" />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">{company.name}</span>
                    <CompanyBadges company={company} />
                  </span>
                  <span className="block text-sm text-muted-foreground @2xl:truncate">{company.oneLiner}</span>
                  <span className="mt-0.5 block text-[13px] text-muted-foreground @5xl:hidden">
                    <span className="@2xl:hidden">{[batch, team, place].filter(Boolean).join(" · ")}</span>
                    <span className="hidden @2xl:inline">{[team, place].filter(Boolean).join(" · ")}</span>
                  </span>
                </span>
                <span className="hidden min-w-0 text-[13px] @2xl:block">
                  <span className="block truncate">{batch}</span>
                  <span className="block truncate text-muted-foreground">{data.industries[company.industry] ?? ""}</span>
                </span>
                <span className="hidden min-w-0 text-[13px] @5xl:block">
                  <span className="block truncate">{place}</span>
                  <span className="block truncate text-muted-foreground">{team}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {companies.length > shown ? (
        <button type="button" onClick={() => setShown(shown + PAGE)} className={`${buttonClass} mt-5`}>
          Show {Math.min(PAGE, companies.length - shown)} more of {fmt(companies.length - shown)}
        </button>
      ) : null}
    </>
  );
}

function NoMatch() {
  const { data, state, toggle } = useExplore();
  const ways = waysOut(data, state.filters);
  return (
    <div className="py-8">
      <h2 className="text-[15px] font-semibold">No company matches all of these.</h2>
      <p className="mt-1 text-sm text-muted-foreground">{ways.length > 0 ? "Remove one to see companies:" : "Clear the filters to start again."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {ways.map((way) => (
          <button key={`${way.key}-${way.value}`} type="button" onClick={() => toggle(way.key, way.value)} className={pillClass}>
            {way.label} <span className="text-muted-foreground">{fmt(way.count)} without it</span>
          </button>
        ))}
      </div>
    </div>
  );
}
