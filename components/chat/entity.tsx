"use client";

import { useState } from "react";
import { MapPin, Users } from "lucide-react";

import { cn } from "../../lib/utils";
import type { CompanyCard } from "../../lib/agent/types";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

/** Company logo on a white tile, with a letter fallback when the image is missing or dead. */
export function CompanyLogo({ src, name, className }: { src: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = cn("size-10 shrink-0 rounded-lg border border-border", className);
  if (!src || failed) {
    return (
      <span aria-hidden="true" className={cn(box, "flex items-center justify-center bg-muted text-sm font-semibold text-muted-foreground")}>
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={cn(box, "bg-white object-contain p-0.5")} />
  );
}

/** Round founder photo, falling back to initials. */
export function PersonAvatar({ src, name, className }: { src: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = cn("size-11 shrink-0 rounded-full border border-border", className);
  if (!src || failed) {
    return (
      <span aria-hidden="true" className={cn(box, "flex items-center justify-center bg-muted text-xs font-semibold text-muted-foreground")}>
        {initials(name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={cn(box, "bg-muted object-cover")} />
  );
}

/** "New York, NY, USA; Remote" reads better as "New York, NY". */
export function shortLocation(location: string | null) {
  if (!location) return null;
  const first = location.split(";")[0]?.trim();
  if (!first) return null;
  const parts = first.split(",").map((part) => part.trim());
  return parts.length >= 3 && parts[parts.length - 1] === "USA" ? parts.slice(0, 2).join(", ") : parts.slice(0, 2).join(", ");
}

export function shortBatch(batch: string | null) {
  if (!batch) return null;
  const named = batch.match(/^(Winter|Spring|Summer|Fall)\s+(\d{4})$/i);
  if (!named) return batch;
  const letter = { winter: "W", spring: "X", summer: "S", fall: "F" }[named[1].toLowerCase()] ?? "";
  return `${letter}${named[2].slice(2)}`;
}

export function BatchBadge({ batch }: { batch: string | null }) {
  if (!batch) return null;
  return (
    <span title={batch} className="inline-flex shrink-0 items-center rounded border border-primary/25 bg-primary/10 px-1.5 py-px font-mono text-[11px] font-medium text-primary">
      {shortBatch(batch)}
    </span>
  );
}

/** Batch, place, team size and hiring status on one quiet line. */
export function CompanyFacts({ company, className }: { company: Pick<CompanyCard, "batch" | "location" | "teamSize" | "isHiring" | "status">; className?: string }) {
  const location = shortLocation(company.location);
  return (
    <span className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground", className)}>
      <BatchBadge batch={company.batch} />
      {location ? (
        <span className="inline-flex items-center gap-1">
          <MapPin aria-hidden="true" className="size-3" />
          {location}
        </span>
      ) : null}
      {company.teamSize ? (
        <span className="inline-flex items-center gap-1">
          <Users aria-hidden="true" className="size-3" />
          {company.teamSize.toLocaleString("en-US")}
        </span>
      ) : null}
      {company.status && company.status !== "Active" ? <span>{company.status}</span> : null}
      {company.isHiring ? (
        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
          Hiring
        </span>
      ) : null}
    </span>
  );
}
