"use client";

import { createContext, useContext, useEffect, useState } from "react";

import type { ActiveFilter, ExploreData, ExploreState, FilterKey, Logo, Selection } from "../../lib/explore-data";
import { cn } from "../../lib/utils";
import { CompanyLogo } from "../company-logo";

export type ExploreView = {
  data: ExploreData;
  state: ExploreState;
  selection: Selection;
  active: ActiveFilter[];
  /** Null until the logos arrive, a moment after the companies. */
  logos: Map<number, Logo> | null;
  /** Each change is one step in the browser's history, unless it only replaces the last one. */
  update: (change: (state: ExploreState) => ExploreState, options?: { replace?: boolean }) => void;
  toggle: (key: FilterKey, value?: number) => void;
  openCompany: (id: number) => void;
};

const ExploreContext = createContext<ExploreView | null>(null);
export const ExploreProvider = ExploreContext.Provider;

export function useExplore() {
  const view = useContext(ExploreContext);
  if (!view) throw new Error("useExplore needs ExploreProvider");
  return view;
}

export const fmt = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
export const percent = (share: number) => (share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`);

export const buttonClass =
  "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-medium transition hover:border-primary disabled:pointer-events-none disabled:opacity-40";
export const pillClass =
  "inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-left text-[13px] transition hover:border-primary";
export const quietClass = "text-[13px] text-muted-foreground underline underline-offset-4 transition hover:text-foreground";
export const selectClass = "h-9 rounded-lg border border-border bg-background px-2 text-sm";

/** Decorative: the company's name always sits beside it. */
export function Mark({ id, name, className }: { id: number; name: string; className?: string }) {
  const { logos } = useExplore();
  const logo = logos?.get(id);
  return (
    <span aria-hidden="true" className="shrink-0">
      {logos
        ? <CompanyLogo name={name} src={logo?.src ?? null} website={logo?.website ?? null} className={className} />
        : <span className={cn("block size-12 rounded-xl border border-border/70 bg-muted", className)} />}
    </span>
  );
}

/** One label that follows the mouse over anything with data-tip. The same words are in each mark's aria-label. */
export function HoverTip() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const mark = event.pointerType === "mouse" && event.target instanceof Element ? event.target.closest("[data-tip]") : null;
      setTip(mark ? { text: mark.getAttribute("data-tip")!, x: event.clientX, y: event.clientY } : null);
    };
    const hide = () => setTip(null);
    document.addEventListener("pointermove", move);
    document.addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("scroll", hide);
    };
  }, []);
  if (!tip) return null;
  const left = tip.x > window.innerWidth - 220;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-50 whitespace-pre-line rounded-md bg-foreground px-2.5 py-1.5 text-[13px] leading-snug text-background"
      style={{ left: tip.x + (left ? -12 : 12), top: tip.y - 12, transform: `translate(${left ? "-100%" : "0"}, -100%)` }}
    >
      {tip.text}
    </div>
  );
}
