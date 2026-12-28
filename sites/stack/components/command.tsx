"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { SearchHit, SearchLink } from "../../../lib/stack/queries";
import { namesCategory } from "../../../lib/stack/search-intent";
import { companyHref, hostOf, plural, vendorHref } from "../links";
import { track } from "./analytics";
import { Logo } from "./logo";

type Scope = "all" | "vendor" | "company" | "category" | "sector";
type Item = { key: string; kind: Exclude<Scope, "all"> | "answer"; label: string; href: string; meta: string; domain?: string | null };
const SCOPES: { id: Scope; label: string }[] = [{ id: "all", label: "All" }, { id: "vendor", label: "Tools" }, { id: "company", label: "Companies" }, { id: "category", label: "Categories" }, { id: "sector", label: "Sectors" }];
const HEADING: Record<Item["kind"], string> = { answer: "Go to", category: "Categories", vendor: "Tools", company: "Companies", sector: "Sectors" };
const noop = () => () => {};
type Opening = { via: "keyboard" | "button" | "menu" | "home" | "example"; text?: string };
const OPEN_EVENT = "stack:open-search";

/** Opens the site search from anywhere on the page, optionally with something already typed. */
export const openSearch = (opening: Opening) => window.dispatchEvent(new CustomEvent<Opening>(OPEN_EVENT, { detail: opening }));

/** Site-wide search in a dialog: Command-K or "/" opens it, and a scope narrows what it looks through. */
export function Command({ categories, sectors }: { categories: { id: string; label: string; group: string }[]; sectors: { id: string; label: string }[] }) {
  const router = useRouter();
  const listId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [result, setResult] = useState<{ key: string; hits: (SearchHit | SearchLink)[]; failed: boolean } | null>(null);
  const [active, setActive] = useState(0);
  const mac = useSyncExternalStore(noop, () => /Mac|iPhone|iPad/.test(navigator.platform), () => true);
  const term = text.trim().toLowerCase();
  const remote = scope === "all" || scope === "vendor" || scope === "company";
  const key = `${scope}:${term}`;

  const show = ({ via, text: typed }: Opening) => {
    if (dialog.current?.open) return;
    if (typed) setText(typed);
    dialog.current?.showModal(); input.current?.select();
    track("search_opened", { surface: "command", via });
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));
      if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey)) {
        event.preventDefault();
        if (dialog.current?.open && event.key === "k") dialog.current.close(); else show({ via: "keyboard" });
      }
    };
    const onOpen = (event: Event) => show((event as CustomEvent<Opening>).detail);
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => { document.removeEventListener("keydown", onKey); window.removeEventListener(OPEN_EVENT, onOpen); };
  }, []);

  useEffect(() => {
    if (!term || !remote) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(term)}${scope === "all" ? "" : `&type=${scope}`}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Search failed");
        const hits: (SearchHit | SearchLink)[] = await response.json();
        setResult({ key, hits, failed: false });
        // Counts and lengths only: what someone typed is never sent.
        if (!hits.length) track("search_no_results", { surface: "command", scope, query_length: term.length });
      } catch { if (!controller.signal.aborted) { setResult({ key, hits: [], failed: true }); track("search_failed", { surface: "command", scope }); } }
    }, 140);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, scope, remote, key]);

  const items = useMemo(() => {
    const wants = (kind: Item["kind"]) => scope === "all" || scope === kind;
    // With nothing typed the categories are the menu; a search for everything shows only the closest few.
    const cap = (list: Item[], few: number) => (scope === "all" && term ? list.slice(0, few) : list);
    const fromCategories = wants("category") ? cap(categories.filter((category) => namesCategory(category, term))
      .map((category): Item => ({ key: `c${category.id}`, kind: "category", label: category.label, href: `/category/${category.id}`, meta: category.group })), 4) : [];
    const fromSectors = wants("sector") && (term || scope === "sector") ? cap(sectors.filter((sector) => sector.label.toLowerCase().includes(term))
      .map((sector): Item => ({ key: `s${sector.id}`, kind: "sector", label: sector.label, href: `/?cohort=${encodeURIComponent(`sector:${sector.id}`)}`, meta: "What these companies use" })), 3) : [];
    const hits = term && remote && result?.key === key ? result.hits.flatMap((hit): Item[] => hit.type === "link"
      // The categories are matched here already, except the one an "alternatives to" search leads to.
      ? hit.kind === "category" && hit.meta === "Category" ? [] : [{ key: `l${hit.href}`, kind: "answer", label: hit.label, href: hit.href, meta: hit.meta }]
      : [hit.type === "vendor"
      ? { key: `v${hit.id}`, kind: "vendor", label: hit.name, href: vendorHref(hit), domain: hit.domain, meta: [categories.find((category) => category.id === hit.category)?.label, `used by ${hit.count.toLocaleString("en-US")}`].filter(Boolean).join(" · ") }
      : { key: `o${hit.id}`, kind: "company", label: hit.name, href: companyHref(hit), domain: hostOf(hit.domain), meta: plural(hit.count, "tool") }]) : [];
    return [...hits.filter((item) => item.kind === "answer"), ...fromCategories, ...hits.filter((item) => item.kind === "vendor"), ...hits.filter((item) => item.kind === "company"), ...fromSectors];
  }, [categories, sectors, scope, term, remote, result, key]);

  const waiting = Boolean(term) && remote && result?.key !== key;
  const failed = remote && result?.key === key && result.failed;
  const at = Math.min(active, Math.max(items.length - 1, 0));
  const go = (item: Item | undefined) => {
    if (!item) return;
    track("search_result_opened", { surface: "command", scope, kind: item.kind, result_href: item.href.split("?")[0], position: items.indexOf(item), query_length: term.length });
    dialog.current?.close();
    router.push(item.href);
  };
  const move = (next: number) => {
    setActive(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <button type="button" className="search-open" onClick={() => show({ via: "button" })} aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}>
        <Search size={17} strokeWidth={2} aria-hidden="true" /><span>Search tools, companies, categories</span><kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <button type="button" className="search-icon" aria-label="Search" onClick={() => show({ via: "menu" })}><Search size={20} strokeWidth={2} aria-hidden="true" /></button>
      <dialog ref={dialog} className="command" aria-label="Search" onClose={() => { setText(""); setScope("all"); setActive(0); }}
        onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
        <div className="command-box">
          <button type="button" className="command-close" onClick={() => dialog.current?.close()}>Cancel</button>
          <input ref={input} type="search" role="combobox" autoComplete="off" value={text} placeholder="Search tools, companies, categories and sectors" aria-label="Search"
            aria-expanded="true" aria-controls={listId} aria-activedescendant={items.length ? `${listId}-${at}` : undefined}
            onChange={(event) => { setText(event.target.value); setActive(0); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); go(items[at]); }
              else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length) { event.preventDefault(); move((at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length); }
            }} />
          <div className="scopes" role="group" aria-label="Search in">
            {SCOPES.map((item) => <button key={item.id} type="button" aria-pressed={scope === item.id} onClick={() => { setScope(item.id); setActive(0); input.current?.focus(); }}>{item.label}</button>)}
          </div>
          <ul id={listId} role="listbox" aria-label="Results">
            {items.map((item, index) => [
              index === 0 || items[index - 1].kind !== item.kind ? <li key={`h${item.kind}`} role="presentation" className="heading">{HEADING[item.kind]}</li> : null,
              <li key={item.key} id={`${listId}-${index}`} role="option" aria-selected={index === at} onMouseMove={() => setActive(index)} onClick={() => go(item)}>
                {item.kind === "vendor" || item.kind === "company" ? <Logo domain={item.domain ?? null} tool={item.kind === "vendor" ? item.label : undefined} /> : <span className="glyph" aria-hidden="true">{item.kind === "answer" ? "→" : item.kind === "category" ? "#" : "◆"}</span>}
                <span className="name">{item.label}</span>
                <small>{item.meta}</small>
              </li>,
            ])}
            {!items.length ? <li className="none" role="option" aria-selected="false" aria-disabled="true">
              {failed ? "Search is unavailable. Try again." : waiting ? "Searching…" : term ? `Nothing with public evidence matches “${text.trim()}”` : scope === "all" ? "Type a name, or ask “clerk vs auth0” or “companies using stripe and clerk”" : `Type a ${scope === "company" ? "company" : "tool"} name`}
            </li> : null}
          </ul>
          <p className="keys"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to open</span><span><kbd>esc</kbd> to close</span></p>
        </div>
      </dialog>
    </>
  );
}
