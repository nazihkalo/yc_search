"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Menu, Search } from "lucide-react";

import { cn } from "../../lib/utils";
import { Wordmark } from "../landing/marketing-nav";
import { CommandMenu } from "./command-menu";
import { ShellProvider, useShell } from "./shell-context";
import { SidebarContent } from "./sidebar";

const RAIL_KEY = "yc-sidebar-rail";
const RAIL_EVENT = "yc-sidebar-rail-changed";

function readRail() {
  try {
    const saved = window.localStorage.getItem(RAIL_KEY);
    if (saved) return saved === "1";
  } catch {
    // storage unavailable
  }
  // Until the reader chooses, narrow windows start with icons only.
  return window.innerWidth < 1280;
}

function subscribeRail(onChange: () => void) {
  window.addEventListener(RAIL_EVENT, onChange);
  window.addEventListener("resize", onChange);
  return () => {
    window.removeEventListener(RAIL_EVENT, onChange);
    window.removeEventListener("resize", onChange);
  };
}

function useRail() {
  const rail = useSyncExternalStore(subscribeRail, readRail, () => false);
  const toggle = () => {
    try {
      window.localStorage.setItem(RAIL_KEY, rail ? "0" : "1");
    } catch {
      // storage unavailable
    }
    window.dispatchEvent(new Event(RAIL_EVENT));
  };
  return [rail, toggle] as const;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ShellProvider>
      <Frame>{children}</Frame>
      <CommandMenu />
    </ShellProvider>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const [rail, toggleRail] = useRail();
  return (
    <div className="flex min-h-dvh">
      <a href="#content" className="sr-only z-50 rounded-md bg-foreground px-3 py-2 text-sm text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Skip to content
      </a>
      <aside
        aria-label="Main"
        className={cn("sticky top-0 hidden h-dvh shrink-0 border-r border-border bg-card lg:block", rail ? "w-14" : "w-60")}
      >
        <SidebarContent rail={rail} onToggleRail={toggleRail} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileBar />
        <div id="content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          {children}
        </div>
      </div>
    </div>
  );
}

function MobileBar() {
  const [open, setOpen] = useState(false);
  const { openMenu, signedIn } = useShell();
  const buttonClass = "inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground";
  return (
    <header className="sticky top-0 z-40 flex h-12 shrink-0 items-center justify-between border-b border-border bg-background px-2 lg:hidden">
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Trigger aria-label="Open menu" className={buttonClass}>
          <Menu aria-hidden="true" className="size-5" />
        </DialogPrimitive.Trigger>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <DialogPrimitive.Content aria-describedby={undefined} className="shell-drawer fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] border-r border-border bg-card outline-none">
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <Link href={signedIn ? "/dashboard" : "/"} aria-label="YC Search home" className="text-foreground">
        <Wordmark />
      </Link>
      <button type="button" onClick={openMenu} aria-label="Search or jump to" className={buttonClass}>
        <Search aria-hidden="true" className="size-5" />
      </button>
    </header>
  );
}
