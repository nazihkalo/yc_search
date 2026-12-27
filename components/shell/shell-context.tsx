"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/nextjs";

export type Thread = { id: string; title: string | null; updatedAt: string; createdAt: string };

type ShellContextValue = {
  signedIn: boolean;
  threads: Thread[];
  threadsLoading: boolean;
  /** False when the server did not delete it; the list is unchanged then. */
  removeThread: (id: string) => Promise<boolean>;
  openMenu: () => void;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
};

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: React.ReactNode }) {
  const { isSignedIn } = useAuth();
  const signedIn = Boolean(isSignedIn);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    const load = () =>
      fetch("/api/threads")
        .then((response) => (response.ok ? (response.json() as Promise<{ threads?: Thread[] }>) : null))
        .then((payload) => {
          // A failed refresh keeps the list already on screen.
          if (payload) setThreads(payload.threads ?? []);
        })
        .catch(() => undefined)
        .finally(() => setThreadsLoading(false));
    void load();
    window.addEventListener("yc-threads-changed", load);
    return () => window.removeEventListener("yc-threads-changed", load);
  }, [signedIn]);

  const removeThread = useCallback(async (id: string) => {
    try {
      const response = await fetch(`/api/threads/${id}`, { method: "DELETE" });
      if (!response.ok) return false;
      setThreads((current) => current.filter((thread) => thread.id !== id));
      return true;
    } catch {
      return false;
    }
  }, []);

  const openMenu = useCallback(() => setMenuOpen(true), []);

  const value = useMemo(
    () => ({ signedIn, threads, threadsLoading, removeThread, openMenu, menuOpen, setMenuOpen }),
    [signedIn, threads, threadsLoading, removeThread, openMenu, menuOpen],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell() {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell needs ShellProvider");
  return value;
}
