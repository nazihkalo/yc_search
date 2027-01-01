"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { CONTEXT_MAX_IDS, type ChatContext } from "../../lib/agent/context";
import type { CanvasView } from "../../lib/agent/types";
import { registerCompanyOpener } from "../../lib/workspace-bridge";

/** Filter setters exposed by SearchDashboard so the explore panel can drive it. */
export type WorkspaceFilterApi = {
  setQuery: (q: string) => void;
  setBatches: (v: string[]) => void;
  setIndustries: (v: string[]) => void;
  setTags: (v: string[]) => void;
  setIsHiring: (v: boolean) => void;
  clearFilters: () => void;
  showResults: () => void;
};

export type ExploreSelection =
  | { kind: "batch"; values: string[]; label: string }
  | { kind: "industry"; value: string }
  | { kind: "tag"; value: string }
  | { kind: "hiring" }
  | { kind: "all" };

type WorkspaceContextValue = {
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  registerFilterApi: (api: WorkspaceFilterApi | null) => void;
  explore: (selection: ExploreSelection) => void;
  /** Label of the last thing picked in the explore panel, for highlighting. */
  activeSelection: string | null;
  /** A result set or company sent from the chat. Null means the browse view is showing. */
  canvas: CanvasView | null;
  openCanvas: (view: CanvasView) => void;
  /** Step back to the previous canvas view, or to browse when there is none. */
  closeCanvas: () => void;
  canvasDepth: number;
  /** What the browse view shows: an open company or the filters in use. */
  setBrowseContext: (context: ChatContext | null) => void;
  /** What is open next to the chat right now, sent along with the next question. */
  chatContext: ChatContext | null;
  /** The chat is on another page, with no pane beside it: a company can be opened, a list or map cannot. */
  detached?: true;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function selectionKey(selection: ExploreSelection): string {
  switch (selection.kind) {
    case "batch":
      return `batch:${selection.label}`;
    case "industry":
      return `industry:${selection.value}`;
    case "tag":
      return `tag:${selection.value}`;
    case "hiring":
      return "hiring";
    case "all":
      return "all";
  }
}

function canvasContext(canvas: CanvasView): ChatContext {
  if (canvas.kind === "company") return { kind: "company", id: canvas.companyId };
  const items = canvas.kind === "companies" ? canvas.companies : canvas.founders;
  return { kind: canvas.kind, label: canvas.title.slice(0, 200), total: items.length, ids: items.slice(0, CONTEXT_MAX_IDS).map((item) => item.id) };
}

export function WorkspaceProvider({
  children,
  initialDrawerOpen = false,
  initialContext = null,
}: {
  children: React.ReactNode;
  initialDrawerOpen?: boolean;
  initialContext?: ChatContext | null;
}) {
  const [drawerOpen, setDrawerOpen] = useState(initialDrawerOpen);
  const [activeSelection, setActiveSelection] = useState<string | null>(null);
  const apiRef = useRef<WorkspaceFilterApi | null>(null);
  const [canvasStack, setCanvasStack] = useState<CanvasView[]>([]);
  const canvas = canvasStack[canvasStack.length - 1] ?? null;

  const [browseContext, setBrowseContext] = useState<ChatContext | null>(initialContext);
  const chatContext = useMemo(
    () => (!drawerOpen ? null : canvas ? canvasContext(canvas) : browseContext),
    [drawerOpen, canvas, browseContext],
  );

  const openCanvas = useCallback((view: CanvasView) => {
    // A company opens on top of the set it came from; a new set replaces everything.
    setCanvasStack((stack) => (view.kind === "company" ? [...stack.filter((item) => item.kind !== "company"), view] : [view]));
    setDrawerOpen(true);
  }, []);
  useEffect(() => registerCompanyOpener((companyId) => openCanvas({ kind: "company", companyId })), [openCanvas]);
  const closeCanvas = useCallback(() => setCanvasStack((stack) => stack.slice(0, -1)), []);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const toggleDrawer = useCallback(() => setDrawerOpen((open) => !open), []);
  const registerFilterApi = useCallback((api: WorkspaceFilterApi | null) => {
    apiRef.current = api;
  }, []);

  const explore = useCallback((selection: ExploreSelection) => {
    const api = apiRef.current;
    if (!api) return;
    api.clearFilters();
    switch (selection.kind) {
      case "batch":
        api.setBatches(selection.values);
        break;
      case "industry":
        api.setIndustries([selection.value]);
        break;
      case "tag":
        api.setTags([selection.value]);
        break;
      case "hiring":
        api.setIsHiring(true);
        break;
      case "all":
        break;
    }
    api.showResults();
    setCanvasStack([]);
    setActiveSelection(selectionKey(selection));
    setDrawerOpen(true);
  }, []);

  const value = useMemo(
    () => ({
      drawerOpen,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      registerFilterApi,
      explore,
      activeSelection,
      canvas,
      openCanvas,
      closeCanvas,
      canvasDepth: canvasStack.length,
      setBrowseContext,
      chatContext,
    }),
    [drawerOpen, openDrawer, closeDrawer, toggleDrawer, registerFilterApi, explore, activeSelection, canvas, openCanvas, closeCanvas, canvasStack.length, chatContext],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

const nothing = () => undefined;

/** Lets the chat's answers open companies on a page that is not the dashboard. */
export function DetachedWorkspace({ openCompany, children }: { openCompany: (id: number) => void; children: React.ReactNode }) {
  const value = useMemo((): WorkspaceContextValue => ({
    detached: true,
    openCanvas: (view) => { if (view.kind === "company") openCompany(view.companyId); },
    drawerOpen: false, canvas: null, canvasDepth: 0, activeSelection: null, chatContext: null,
    openDrawer: nothing, closeDrawer: nothing, toggleDrawer: nothing, registerFilterApi: nothing, explore: nothing, closeCanvas: nothing, setBrowseContext: nothing,
  }), [openCompany]);
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
