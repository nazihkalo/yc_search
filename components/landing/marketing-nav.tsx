"use client";

import Link from "next/link";
import { Show, SignInButton, SignUpButton } from "@clerk/nextjs";

import { ThemeToggle } from "../theme-toggle";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-baseline text-[17px] font-semibold tracking-[-0.03em] ${className}`}>
      yc<span className="px-[1px] text-primary">/</span>search
    </span>
  );
}

const BROWSE = [["/explore", "Explore"], ["/batches", "Batches"], ["/industries", "Industries"], ["/tags", "Tags"], ["/stack", "Tech stack"]];

function BrowseLinks() {
  return BROWSE.map(([href, label]) => (
    <Link key={href} href={href} className="whitespace-nowrap transition hover:text-foreground">{label}</Link>
  ));
}

export function MarketingNav() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="text-foreground" aria-label="yc search home">
          <Wordmark />
        </Link>
        <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex" aria-label="Browse">
          <BrowseLinks />
        </nav>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button
                type="button"
                className="h-8 rounded-md px-3 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                Sign in
              </button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button
                type="button"
                className="h-8 rounded-md bg-foreground px-3 text-sm font-medium text-background transition hover:bg-primary"
              >
                Get started
              </button>
            </SignUpButton>
          </Show>
          <Show when="signed-in">
            <Link
              href="/dashboard"
              className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition hover:bg-primary"
            >
              Open app
            </Link>
          </Show>
        </div>
      </div>
      {/* A phone has no room for these beside the buttons, and no other way to see them without scrolling. */}
      <nav className="flex justify-between gap-4 overflow-x-auto border-t border-border px-4 py-2.5 text-sm text-muted-foreground [scrollbar-width:none] sm:justify-start sm:gap-7 sm:px-6 md:hidden" aria-label="Browse">
        <BrowseLinks />
      </nav>
    </header>
  );
}
