"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "../../lib/utils";

// Adapted from BoardUI "Composer Loader" (MIT, see ./LICENSE).

const RADIUS = 16;
const BAND = 26;

/**
 * A band of light that travels round the composer's rim while the agent works. It paints
 * the surface itself, so the composer inside must be transparent.
 */
export function ComposerLight({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  const frameRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => setBox({ w: frame.clientWidth, h: frame.clientHeight }));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const band = (width: number, blur: number, opacity: number) =>
    box ? (
      <rect
        width={box.w}
        height={box.h}
        rx={RADIUS}
        pathLength={100}
        fill="none"
        stroke="var(--primary)"
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={`${BAND} ${100 - BAND}`}
        className="bui-composer-band"
        style={{ opacity, filter: blur ? `blur(${blur}px)` : undefined }}
      />
    ) : null;

  return (
    <div className={cn("relative rounded-2xl", className)}>
      <span aria-hidden="true" className="absolute inset-0 rounded-2xl bg-card shadow-sm" />
      <span
        ref={frameRef}
        aria-hidden="true"
        className={cn("pointer-events-none absolute inset-0 overflow-hidden rounded-2xl transition-opacity duration-500", active ? "opacity-100" : "opacity-0")}
      >
        {active && box ? (
          <svg width="100%" height="100%" viewBox={`0 0 ${box.w} ${box.h}`}>
            {band(14, 9, 0.35)}
            {band(2.5, 0, 0.9)}
          </svg>
        ) : null}
      </span>
      <div className="relative rounded-2xl border border-border transition-colors focus-within:border-foreground/30">{children}</div>
    </div>
  );
}
