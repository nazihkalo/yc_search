"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Command as Cmdk } from "cmdk";
import { MessageSquare, Search, Sparkles, SquarePen, SunMoon } from "lucide-react";
import { useTheme } from "next-themes";

import { sendToChat } from "../../lib/chat-input";
import { openCompanyInWorkspace } from "../../lib/workspace-bridge";
import { BatchBadge, CompanyLogo } from "../chat/entity";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { ASK_ITEM, BROWSE_ITEMS, dashboardHref } from "./nav-items";
import { useShell } from "./shell-context";

type Suggestion = { id: number; name: string; oneLiner: string | null; batch: string | null; logoUrl: string | null };

const itemClass =
  "flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 text-[13px] text-foreground outline-none data-[selected=true]:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
const groupClass =
  "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground";

/** ⌘K from anywhere: ask the analyst, open a company by name, reopen a chat, or change page. */
export function CommandMenu() {
  const { menuOpen, setMenuOpen } = useShell();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setMenuOpen(!menuOpen);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, setMenuOpen]);

  return (
    <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
      <DialogContent showCloseButton={false} className="top-[12vh] block max-w-[540px] translate-y-0 overflow-hidden rounded-2xl bg-popover p-0 sm:max-w-[540px]">
        <DialogTitle className="sr-only">Search or jump to</DialogTitle>
        <DialogDescription className="sr-only">Ask a question, open a company, or go to a page.</DialogDescription>
        {/* Mounted only while open, so every opening starts from an empty query. */}
        <Menu onClose={() => setMenuOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

const PAGES = [ASK_ITEM, ...BROWSE_ITEMS];

function namesPage(text: string) {
  return text.length > 1 && PAGES.some((item) => item.label.toLowerCase().startsWith(text.toLowerCase()));
}

function Menu({ onClose }: { onClose: () => void }) {
  const { signedIn, threads } = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; companies: Suggestion[] }>({ query: "", companies: [] });
  // The highlighted row. cmdk keeps the old one when rows appear above it, and companies arrive late.
  const [selected, setSelected] = useState("");

  const text = query.trim();
  const lower = text.toLowerCase();

  useEffect(() => {
    if (!signedIn || text.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/suggest?q=${encodeURIComponent(text)}`, { signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<{ companies: Suggestion[] }>) : { companies: [] }))
        .then(({ companies }) => {
          setFound({ query: text, companies });
          // A name typed from its start means that company; otherwise Enter still asks the question.
          const [first] = companies;
          // Page names win over a company that shares them, such as TAG and Tags.
          if (!namesPage(text) && first?.name.toLowerCase().startsWith(text.toLowerCase())) setSelected(`company-${first.id}`);
        })
        .catch(() => undefined);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [signedIn, text]);

  const run = (action: () => void) => {
    onClose();
    action();
  };

  const ask = () => {
    if (!signedIn) {
      router.push(`/sign-up?q=${encodeURIComponent(text)}`);
      return;
    }
    // Held until the chat mounts when this is asked from another page.
    if (pathname !== "/dashboard") router.push("/dashboard");
    sendToChat(text);
  };

  const companies = text.length >= 2 ? found.companies : [];
  const pages = PAGES.filter((item) => item.label.toLowerCase().includes(lower));
  const chats = threads.filter((thread) => (thread.title ?? "").toLowerCase().includes(lower)).slice(0, text ? 5 : 4);
  const showActions = !text || "new chat".includes(lower) || "light dark theme".includes(lower);

  // Typing a page's name means going there, so it sits first and Enter opens it.
  const pageNamed = namesPage(text);
  const pageGroup = pages.length > 0 ? (
      <Cmdk.Group heading="Go to" className={groupClass}>
        {pages.map((item) => (
          <Cmdk.Item key={item.href} value={`page-${item.href}`} onSelect={() => run(() => router.push(item.href))} className={itemClass}>
            <item.icon aria-hidden="true" />
            {item.label}
          </Cmdk.Item>
        ))}
      </Cmdk.Group>
    ) : null;

  return (
    <Cmdk shouldFilter={false} value={selected} onValueChange={setSelected} label="Search or jump to" className="flex flex-col">
      <div className="flex h-12 items-center gap-2.5 border-b border-border px-4">
        <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <Cmdk.Input
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder={signedIn ? "Ask a question or find a company" : "Ask a question or go to a page"}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <Cmdk.List className="max-h-[min(420px,60vh)] scroll-py-1.5 overflow-y-auto overscroll-contain p-1.5">
        {pageNamed ? pageGroup : null}
        {/* A company typed by name comes before the question. */}
        {companies.length > 0 ? (
          <Cmdk.Group heading="Companies" className={groupClass}>
            {companies.map((company) => (
              <Cmdk.Item
                key={company.id}
                value={`company-${company.id}`}
                onSelect={() => run(() => { if (!openCompanyInWorkspace(company.id)) router.push(`/companies/${company.id}`); })}
                className={itemClass}
              >
                <CompanyLogo src={company.logoUrl} name={company.name} className="size-6 rounded-md text-[11px]" />
                <span className="shrink-0 font-medium">{company.name}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{company.oneLiner}</span>
                <BatchBadge batch={company.batch} />
              </Cmdk.Item>
            ))}
          </Cmdk.Group>
        ) : null}
        {text ? (
          <Cmdk.Group heading="Analyst" className={groupClass}>
            <Cmdk.Item value="ask" onSelect={() => run(ask)} className={itemClass}>
              <Sparkles aria-hidden="true" className="!text-primary" />
              <span className="min-w-0 truncate">Ask “{text}”</span>
            </Cmdk.Item>
          </Cmdk.Group>
        ) : null}
        {pageNamed ? null : pageGroup}
        {chats.length > 0 ? (
          <Cmdk.Group heading="Recent chats" className={groupClass}>
            {chats.map((thread) => (
              <Cmdk.Item
                key={thread.id}
                value={`chat-${thread.id}`}
                onSelect={() => run(() => router.push(dashboardHref(pathname, window.location.search, thread.id), { scroll: false }))}
                className={itemClass}
              >
                <MessageSquare aria-hidden="true" />
                <span className="truncate">{thread.title ?? "New conversation"}</span>
              </Cmdk.Item>
            ))}
          </Cmdk.Group>
        ) : null}
        {showActions ? (
          <Cmdk.Group heading="Actions" className={groupClass}>
            {signedIn ? (
              <Cmdk.Item value="new-chat" onSelect={() => run(() => router.push(dashboardHref(pathname, window.location.search, null), { scroll: false }))} className={itemClass}>
                <SquarePen aria-hidden="true" />
                New chat
              </Cmdk.Item>
            ) : null}
            <Cmdk.Item value="theme" onSelect={() => run(() => setTheme(resolvedTheme === "light" ? "dark" : "light"))} className={itemClass}>
              <SunMoon aria-hidden="true" />
              Switch to {resolvedTheme === "light" ? "dark" : "light"} mode
            </Cmdk.Item>
          </Cmdk.Group>
        ) : null}
      </Cmdk.List>
      <div className="flex h-9 items-center gap-4 border-t border-border px-4 text-xs text-muted-foreground">
        <span><kbd className="font-mono">↑↓</kbd> move</span>
        <span><kbd className="font-mono">↵</kbd> open</span>
        <span><kbd className="font-mono">esc</kbd> close</span>
      </div>
    </Cmdk>
  );
}
