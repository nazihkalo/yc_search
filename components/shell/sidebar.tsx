"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import { PanelLeftClose, PanelLeftOpen, Search, SquarePen, Trash2 } from "lucide-react";

import { cn } from "../../lib/utils";
import { Wordmark } from "../landing/marketing-nav";
import { ThemeToggle } from "../theme-toggle";
import { ASK_ITEM, BROWSE_ITEMS, dashboardHref, type NavItem } from "./nav-items";
import { useShell, type Thread } from "./shell-context";

const rowClass =
  "flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-muted-foreground outline-none transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

function NavLink({ item, rail, onNavigate }: { item: NavItem; rail: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={rail ? item.label : undefined}
      title={rail ? item.label : undefined}
      className={cn(rowClass, rail && "justify-center px-0", active && "bg-muted font-medium text-foreground")}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {rail ? null : item.label}
    </Link>
  );
}

function ThreadRow({ thread, active, onOpen, onRemoved }: { thread: Thread; active: boolean; onOpen: () => void; onRemoved: () => void }) {
  const { removeThread } = useShell();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = thread.title ?? "New conversation";

  if (confirming) {
    return (
      <li className="flex h-8 items-center gap-1 rounded-md bg-muted pl-2 pr-1 text-xs">
        <span className="flex-1 truncate text-foreground">{failed ? "Could not delete" : "Delete this chat?"}</span>
        <button type="button" onClick={() => { setConfirming(false); setFailed(false); }} className="rounded px-1.5 py-1 text-muted-foreground hover:text-foreground">
          Keep
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => void removeThread(thread.id).then((removed) => (removed ? onRemoved() : setFailed(true)))}
          className="rounded px-1.5 py-1 font-medium text-destructive hover:bg-destructive/10"
        >
          {failed ? "Retry" : "Delete"}
        </button>
      </li>
    );
  }

  return (
    <li className="group/thread relative">
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        title={title}
        className={cn(rowClass, "pr-8 text-left", active && "bg-muted text-foreground")}
      >
        <span className="truncate">{title}</span>
      </button>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={`Delete ${title}`}
        className="absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 transition hover:text-destructive focus-visible:opacity-100 group-hover/thread:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Trash2 aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  );
}

function RecentChats({ onNavigate }: { onNavigate?: () => void }) {
  const { threads, threadsLoading } = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeId = searchParams.get("thread");

  if (threadsLoading) {
    return (
      <div aria-busy="true" className="space-y-2 px-2 pt-1">
        {[80, 64, 72].map((width) => (
          <div key={width} className="h-3 animate-pulse rounded bg-muted" style={{ width: `${width}%` }} />
        ))}
      </div>
    );
  }
  if (threads.length === 0) {
    return <p className="px-2 text-xs leading-5 text-muted-foreground">Your questions are saved here.</p>;
  }
  return (
    <ul className="space-y-px">
      {threads.map((thread) => (
        <ThreadRow
          key={thread.id}
          thread={thread}
          active={thread.id === activeId}
          onOpen={() => {
            router.push(dashboardHref(pathname, window.location.search, thread.id), { scroll: false });
            onNavigate?.();
          }}
          onRemoved={() => {
            if (thread.id === activeId) router.push(dashboardHref(pathname, window.location.search, null), { scroll: false });
          }}
        />
      ))}
    </ul>
  );
}

/** The same content in the desktop column and the mobile drawer. `rail` is the icon-only width. */
export function SidebarContent({ rail = false, onToggleRail, onNavigate }: { rail?: boolean; onToggleRail?: () => void; onNavigate?: () => void }) {
  const { openMenu, signedIn } = useShell();
  const router = useRouter();
  const pathname = usePathname();

  const newChat = () => {
    router.push(dashboardHref(pathname, window.location.search, null), { scroll: false });
    onNavigate?.();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn("flex h-12 shrink-0 items-center px-3", rail ? "justify-center" : "justify-between")}>
        {rail ? null : (
          <Link href={signedIn ? "/dashboard" : "/"} onClick={onNavigate} aria-label="YC Search home" className="rounded px-1 text-foreground">
            <Wordmark />
          </Link>
        )}
        {onToggleRail ? (
          <button
            type="button"
            onClick={onToggleRail}
            aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!rail}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            {rail ? <PanelLeftOpen aria-hidden="true" className="size-4" /> : <PanelLeftClose aria-hidden="true" className="size-4" />}
          </button>
        ) : null}
      </div>

      <div className="space-y-px px-2 pt-1">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openMenu();
          }}
          aria-label="Search or jump to"
          title={rail ? "Search (⌘K)" : undefined}
          className={cn(rowClass, "mb-2 border border-border bg-background", rail && "justify-center px-0")}
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          {rail ? null : (
            <>
              <span className="flex-1 text-left">Search</span>
              <kbd className="rounded border border-border px-1 font-mono text-[10px] leading-4">⌘K</kbd>
            </>
          )}
        </button>
        {signedIn ? (
          <button type="button" onClick={newChat} aria-label="New chat" title={rail ? "New chat" : undefined} className={cn(rowClass, rail && "justify-center px-0")}>
            <SquarePen aria-hidden="true" className="size-4 shrink-0" />
            {rail ? null : "New chat"}
          </button>
        ) : null}
        <NavLink item={ASK_ITEM} rail={rail} onNavigate={onNavigate} />
      </div>

      <nav aria-label="Browse" className="mt-4 space-y-px px-2">
        {rail ? null : <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Browse</p>}
        {BROWSE_ITEMS.map((item) => (
          <NavLink key={item.href} item={item} rail={rail} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {signedIn && !rail ? (
          <section aria-label="Recent chats">
            <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Recent</p>
            <Suspense fallback={null}>
              <RecentChats onNavigate={onNavigate} />
            </Suspense>
          </section>
        ) : null}
      </div>

      <div className={cn("flex shrink-0 items-center gap-2 border-t border-border p-3", rail ? "flex-col" : "justify-between")}>
        <Show when="signed-in">
          <UserButton appearance={{ elements: { avatarBox: "size-7" } }} />
        </Show>
        {/* Profile and list pages are public, so visitors from search need a way in. */}
        <Show when="signed-out">
          {rail ? null : (
            <div className="flex items-center gap-1">
              <SignUpButton mode="modal">
                <button type="button" className="h-8 rounded-md bg-foreground px-3 text-[13px] font-medium text-background transition hover:bg-primary">
                  Sign up free
                </button>
              </SignUpButton>
              <SignInButton mode="modal">
                <button type="button" className="h-8 rounded-md px-2 text-[13px] text-muted-foreground transition hover:text-foreground">
                  Sign in
                </button>
              </SignInButton>
            </div>
          )}
        </Show>
        <ThemeToggle />
      </div>
    </div>
  );
}
