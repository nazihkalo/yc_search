"use client";

import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";

// Adapted from BoardUI "Agent Thinking" (MIT, see ./LICENSE).

/** A 3x3 dot grid with a bright front gliding from top left to bottom right. */
export function ThinkingDots({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 grid-cols-3 gap-[2px] text-primary", className)}>
      {Array.from({ length: 9 }, (_, index) => (
        <span
          key={index}
          className="bui-dot size-[3px] rounded-[1px] bg-current"
          style={{ animationDelay: `${((index % 3) + Math.floor(index / 3)) * 120}ms` }}
        />
      ))}
    </span>
  );
}

function ElapsedTimer() {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = performance.now();
    const id = window.setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 500);
    return () => window.clearInterval(id);
  }, []);
  // Short waits do not need a clock.
  if (elapsed < 2) return null;
  return (
    <span aria-hidden="true" className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
      {elapsed}s
    </span>
  );
}

export function AgentThinking({ label = "Thinking", className }: { label?: string; className?: string }) {
  return (
    <span role="status" className={cn("flex min-w-0 items-center gap-2.5 text-[13px]", className)}>
      <ThinkingDots />
      <span className="bui-shimmer truncate">{label}</span>
      <ElapsedTimer />
    </span>
  );
}
