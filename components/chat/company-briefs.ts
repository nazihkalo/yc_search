"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { CompanyCard } from "../../lib/agent/types";

/**
 * Card-sized company facts for links in answers. Companies the agent already read are
 * seeded from the message; anything else is fetched once, in batches.
 */
const cache = new Map<number, CompanyCard | null>();
const listeners = new Set<() => void>();
const queued = new Set<number>();
let timer: ReturnType<typeof setTimeout> | null = null;

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function seedCompanyBriefs(companies: readonly CompanyCard[]) {
  let changed = false;
  for (const company of companies) {
    if (!cache.get(company.id)) {
      cache.set(company.id, company);
      changed = true;
    }
  }
  if (changed) notify();
}

async function flush() {
  timer = null;
  const ids = [...queued];
  queued.clear();
  if (ids.length === 0) return;
  let found: CompanyCard[] = [];
  try {
    const response = await fetch(`/api/companies/brief?ids=${ids.join(",")}`);
    if (response.ok) found = ((await response.json()) as { companies?: CompanyCard[] }).companies ?? [];
  } catch {
    // Leave them unresolved: the link still works without its card.
  }
  const byId = new Map(found.map((company) => [company.id, company]));
  for (const id of ids) cache.set(id, byId.get(id) ?? null);
  notify();
}

function request(id: number) {
  if (cache.has(id) || queued.has(id)) return;
  queued.add(id);
  timer ??= setTimeout(flush, 40);
}

/** `undefined` while loading, `null` when the company is unknown. */
export function useCompanyBrief(id: number): CompanyCard | null | undefined {
  const brief = useSyncExternalStore(
    subscribe,
    () => cache.get(id),
    () => undefined,
  );
  useEffect(() => {
    request(id);
  }, [id]);
  return brief;
}
