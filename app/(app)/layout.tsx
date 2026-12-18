import Link from "next/link";
import { Show, SignUpButton, UserButton } from "@clerk/nextjs";

import { ThemeToggle } from "../../components/theme-toggle";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="min-h-screen">
        <header className="sticky top-0 z-40 border-b border-border/40 bg-background/70 backdrop-blur">
          <div className="flex h-12 w-full items-center justify-between px-4 sm:px-6 lg:px-8">
            <Link
              href="/dashboard"
              className="inline-flex items-baseline gap-0.5 text-lg font-semibold tracking-[-0.04em] text-foreground transition hover:text-primary"
            >
              yc<span className="text-primary">·</span>search
            </Link>
            <div className="flex items-center gap-3">
              <ThemeToggle />
              <Show when="signed-in">
                <UserButton
                  appearance={{
                    elements: {
                      avatarBox: "size-8 ring-1 ring-border/60",
                    },
                  }}
                />
              </Show>
              {/* Profile pages are public, so visitors from search and AI answers need a way in. */}
              <Show when="signed-out">
                <SignUpButton mode="modal">
                  <button
                    type="button"
                    className="h-8 rounded-md bg-foreground px-3 text-sm font-medium text-background transition hover:bg-primary"
                  >
                    Search every YC company
                  </button>
                </SignUpButton>
              </Show>
            </div>
          </div>
        </header>
        {children}
      </div>
    </>
  );
}
