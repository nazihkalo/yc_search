"use client";

import type { Answer } from "../../lib/explore-ask";
import { cn } from "../../lib/utils";
import { fmt, Mark, useExplore } from "./shared";

/** An answer counted from the page's own data. */
export function AnswerView({ answer, onCompany }: { answer: Answer; onCompany: (id: number) => void }) {
  const { data } = useExplore();
  return (
    <div className="space-y-2.5 text-sm leading-relaxed">
      {answer.lead || answer.text ? (
        <p>{answer.lead ? <strong className="font-semibold">{answer.lead}</strong> : null} {answer.text}</p>
      ) : null}
      {answer.bars ? (
        <ul className="grid grid-cols-[minmax(0,auto)_minmax(4rem,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 text-[13px]">
          {answer.bars.map((bar) => (
            <li key={bar.label} className={cn("contents", bar.on && "font-semibold")}>
              <span className="max-w-40 truncate">{bar.label}</span>
              <span aria-hidden="true" className="h-2 rounded-r-sm bg-muted">
                <span className={cn("block h-full min-w-px rounded-r-sm", bar.on ? "bg-primary" : "bg-foreground/35")} style={{ width: `${bar.share * 100}%` }} />
              </span>
              <span className="text-right tabular-nums">{bar.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {answer.table ? (
        <table className="w-full text-[13px] tabular-nums">
          <thead>
            <tr>
              {answer.table.head.map((cell, index) => (
                index === 0 ? <td key="corner" /> : <th key={index} scope="col" className="max-w-32 pb-1.5 pl-2.5 text-right align-bottom font-semibold">{cell}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {answer.table.rows.map(([label, ...cells]) => (
              <tr key={label} className="[&>*]:border-t [&>*]:border-border">
                <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">{label}</th>
                {cells.map((cell, index) => <td key={index} className="py-1.5 pl-2.5 text-right">{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {answer.companies ? (
        <ul>
          {answer.companies.map((id) => {
            const company = data.byId.get(id);
            return company ? (
              <li key={id}>
                <button type="button" onClick={() => onCompany(id)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted">
                  <Mark id={id} name={company.name} className="size-8 rounded-md" />
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="block truncate font-semibold">{company.name}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{company.oneLiner}</span>
                  </span>
                  {company.team > 0 ? <span className="text-[13px] tabular-nums text-muted-foreground">{fmt(company.team)}<span className="sr-only"> people</span></span> : null}
                </button>
              </li>
            ) : null;
          })}
        </ul>
      ) : null}
      {answer.note ? <p className="text-[13px] text-muted-foreground">{answer.note}</p> : null}
    </div>
  );
}
