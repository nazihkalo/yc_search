"use client";

import { Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import { dashboardHref } from "../shell/nav-items";
import { useShell } from "../shell/shell-context";

/** Title of the open conversation. The list of past ones is in the sidebar. */
export function ChatToolbar({ trailing }: { trailing?: React.ReactNode }) {
  const router = useRouter();
  const activeId = useSearchParams().get("thread");
  const { threads } = useShell();
  const title = threads.find((thread) => thread.id === activeId)?.title ?? (activeId ? "Conversation" : "New conversation");

  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
      <span className="truncate text-[13px] text-foreground">{title}</span>
      <div className="flex shrink-0 items-center gap-1">
        {activeId ? (
          <button
            type="button"
            onClick={() => router.push(dashboardHref("/dashboard", window.location.search, null), { scroll: false })}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground lg:hidden"
          >
            <Plus aria-hidden="true" className="size-3" />
            New chat
          </button>
        ) : null}
        {trailing}
      </div>
    </div>
  );
}
