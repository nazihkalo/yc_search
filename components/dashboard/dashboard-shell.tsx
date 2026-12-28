"use client";

import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Compass, MessageSquare, PanelRightClose, PanelRightOpen, Rows3 } from "lucide-react";

import type { ChatContext } from "../../lib/agent/context";
import { cn } from "../../lib/utils";
import { ResultCanvas } from "../chat/canvas";
import { ChatPanel } from "../chat/chat-panel";
import { ChatToolbar } from "./chat-toolbar";
import { ExplorePanel, useOverview } from "./explore-panel";
import { PendingQuestionReplay } from "./pending-question-replay";
import { useWorkspace, WorkspaceProvider } from "./workspace-context";

const DRAWER_WIDTH_KEY = "yc-drawer-width";
const DRAWER_WIDTH_DEFAULT = 720;
const DRAWER_WIDTH_MIN = 420;
const DRAWER_WIDTH_MAX = 1200;

type MobileTab = "explore" | "chat" | "results";

const noSubscription = () => () => undefined;

function readDrawerWidth() {
  try {
    const saved = parseInt(window.localStorage.getItem(DRAWER_WIDTH_KEY) ?? "", 10);
    if (Number.isFinite(saved)) return Math.min(Math.max(saved, DRAWER_WIDTH_MIN), DRAWER_WIDTH_MAX);
  } catch {
    // storage unavailable
  }
  return DRAWER_WIDTH_DEFAULT;
}

function useMinWidth(px: number) {
  const media = `(min-width: ${px}px)`;
  return useSyncExternalStore(
    (onStoreChange) => {
      const mql = window.matchMedia(media);
      mql.addEventListener("change", onStoreChange);
      return () => mql.removeEventListener("change", onStoreChange);
    },
    () => window.matchMedia(media).matches,
    () => true,
  );
}

function useLockDocumentScroll() {
  useEffect(() => {
    const html = document.documentElement.style.overflow;
    const body = document.body.style.overflow;
    const height = document.body.style.height;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.height = "100dvh";
    return () => {
      document.documentElement.style.overflow = html;
      document.body.style.overflow = body;
      document.body.style.height = height;
    };
  }, []);
}

export function DashboardShell({
  children,
  copilotEnabled,
  resultsOpen,
  linkContext,
}: {
  children: React.ReactNode;
  copilotEnabled: boolean;
  /** Read from the URL on the server, so the first HTML already has the right panes. */
  resultsOpen: boolean;
  /** Also from the URL: what the chat is about until the results have loaded. */
  linkContext: ChatContext | null;
}) {
  // Without chat, results are the main surface, so start with them open.
  return (
    <WorkspaceProvider initialDrawerOpen={!copilotEnabled || resultsOpen} initialContext={linkContext}>
      <Workspace copilotEnabled={copilotEnabled}>{children}</Workspace>
    </WorkspaceProvider>
  );
}

function Workspace({ children, copilotEnabled }: { children: React.ReactNode; copilotEnabled: boolean }) {
  useLockDocumentScroll();
  const workspace = useWorkspace();
  const drawerOpen = workspace?.drawerOpen ?? false;
  const canvas = workspace?.canvas ?? null;
  const isLg = useMinWidth(1024);
  const { overview } = useOverview();

  const [mobileTab, setMobileTab] = useState<MobileTab>(copilotEnabled ? "chat" : "results");
  // Anything that opens the drawer (explore panel, chat tools) should surface results on mobile.
  const [prevDrawerOpen, setPrevDrawerOpen] = useState(drawerOpen);
  if (drawerOpen !== prevDrawerOpen) {
    setPrevDrawerOpen(drawerOpen);
    if (drawerOpen) setMobileTab("results");
  }
  // The drawer may already be open from an earlier result, so follow each new one too.
  const [prevCanvas, setPrevCanvas] = useState(canvas);
  if (canvas !== prevCanvas) {
    setPrevCanvas(canvas);
    if (canvas) setMobileTab("results");
  }

  const savedWidth = useSyncExternalStore(noSubscription, readDrawerWidth, () => DRAWER_WIDTH_DEFAULT);
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null);
  const drawerWidth = draggedWidth ?? savedWidth;
  useEffect(() => {
    if (draggedWidth === null) return;
    try {
      window.localStorage.setItem(DRAWER_WIDTH_KEY, String(draggedWidth));
    } catch {
      // storage unavailable
    }
  }, [draggedWidth]);

  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const onDragStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      dragRef.current = { startX: e.clientX, startWidth: drawerWidth };
      const onMove = (ev: PointerEvent) => {
        if (!dragRef.current) return;
        const next = dragRef.current.startWidth + (dragRef.current.startX - ev.clientX);
        const max = Math.min(DRAWER_WIDTH_MAX, window.innerWidth - 560);
        setDraggedWidth(Math.min(Math.max(next, DRAWER_WIDTH_MIN), Math.max(DRAWER_WIDTH_MIN, max)));
      };
      const onUp = () => {
        dragRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [drawerWidth],
  );

  // The right side holds one thing at a time: the overview, or the companies it leads to.
  // Closing the companies brings the overview back.
  const showExplore = isLg ? !(copilotEnabled && drawerOpen) : mobileTab === "explore";
  const showChat = copilotEnabled && (isLg || mobileTab === "chat");
  // Desktop without chat: results take the whole center. Mobile: only on its tab.
  const showResults = isLg ? drawerOpen || !copilotEnabled : mobileTab === "results";

  const drawerToggle = copilotEnabled ? (
    <button
      type="button"
      onClick={() => workspace?.toggleDrawer()}
      className={cn(
        "hidden h-7 items-center gap-1.5 rounded-md px-2 text-xs transition lg:inline-flex",
        drawerOpen ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
      aria-pressed={drawerOpen}
    >
      {drawerOpen ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />}
      {drawerOpen ? "Hide companies" : "Browse companies"}
    </button>
  ) : null;

  return (
    <div className="flex h-[calc(100dvh-3rem)] min-h-0 lg:h-dvh w-full flex-col overflow-hidden bg-background">
      <div className="flex min-h-0 flex-1">
        {copilotEnabled ? (
          <PendingQuestionReplay />
        ) : null}

        {copilotEnabled ? (
          <section
            aria-label="Chat"
            className={cn("min-h-0 min-w-0 flex-1 flex-col", showChat ? "flex" : "hidden")}
          >
            <Suspense fallback={null}>
              <ChatToolbar trailing={drawerToggle} />
            </Suspense>
            <Suspense fallback={null}>
              <ChatPanel overview={overview} />
            </Suspense>
          </section>
        ) : null}

        {/* The pane shows a result sent from the chat, or the browse view. */}
        <section
          aria-label="Companies"
          data-browse-pane
          className={cn(
            "relative min-h-0 min-w-0 flex-col bg-background",
            showResults ? "flex" : "hidden",
            copilotEnabled && isLg ? "shrink-0 border-l border-border" : "flex-1",
          )}
          // The chat keeps a readable width however wide the pane was dragged on a larger screen.
          style={copilotEnabled && isLg ? { width: drawerWidth, maxWidth: "calc(100% - 24rem)" } : undefined}
        >
          {copilotEnabled && isLg ? (
            <div
              onPointerDown={onDragStart}
              className="absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize transition-colors hover:bg-primary/20"
              title="Drag to resize"
              aria-hidden="true"
            />
          ) : null}
          {copilotEnabled && isLg && !canvas ? (
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
              <span className="text-sm font-medium">Companies</span>
              <button
                type="button"
                onClick={() => workspace?.closeDrawer()}
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                aria-label="Close companies"
                title="Back to the overview"
              >
                <PanelRightClose className="size-4" />
              </button>
            </div>
          ) : null}
          {canvas ? <ResultCanvas view={canvas} /> : null}
          {/* Browse stays mounted behind a chat result so its filters and scroll survive. */}
          <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5", canvas && "hidden")}>{children}</div>
        </section>

        {showExplore ? (
          <aside
            aria-label="Explore the data"
            className="min-h-0 w-full shrink-0 overflow-y-auto overscroll-contain border-border bg-background lg:w-[300px] lg:border-l"
          >
            <ExplorePanel overview={overview} />
          </aside>
        ) : null}
      </div>

      <nav className="shrink-0 border-t border-border bg-background lg:hidden" aria-label="Sections">
        <div className="flex">
          <MobileTabButton active={mobileTab === "explore"} onClick={() => setMobileTab("explore")} icon={<Compass className="size-5" />}>
            Explore
          </MobileTabButton>
          {copilotEnabled ? (
            <MobileTabButton active={mobileTab === "chat"} onClick={() => setMobileTab("chat")} icon={<MessageSquare className="size-5" />}>
              Ask
            </MobileTabButton>
          ) : null}
          <MobileTabButton active={mobileTab === "results"} onClick={() => setMobileTab("results")} icon={<Rows3 className="size-5" />}>
            Companies
          </MobileTabButton>
        </div>
      </nav>
    </div>
  );
}

function MobileTabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex flex-1 flex-col items-center gap-0.5 py-2.5 text-xs font-medium transition",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
