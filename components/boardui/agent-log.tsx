import type { ReactNode } from "react";

import { cn } from "../../lib/utils";

// Adapted from BoardUI "Agent Log" (MIT, see ./LICENSE).

// The elbow sits at a fixed distance from the row's top, so a row whose text wraps
// still branches at its first line.
const BRANCH_Y = 14;
const BRANCH_RADIUS = 6;
const BRANCH_PATH = `M0.5 0 V${BRANCH_Y - BRANCH_RADIUS} Q0.5 ${BRANCH_Y} ${0.5 + BRANCH_RADIUS} ${BRANCH_Y} H11.5`;

function RowConnector({ last, animate }: { last: boolean; animate: boolean }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-3 text-foreground/25">
      <svg width={12} height={BRANCH_Y + 1} viewBox={`0 0 12 ${BRANCH_Y + 1}`} fill="none" className="absolute left-0 top-0">
        <path d={BRANCH_PATH} pathLength={1} stroke="currentColor" className={animate ? "bui-branch" : undefined} />
      </svg>
      {last ? null : <span className="absolute bottom-0 left-0 w-px bg-current" style={{ top: BRANCH_Y - BRANCH_RADIUS }} />}
    </span>
  );
}

/** One line of the agent's work, hung off a guide that joins it to the lines around it. */
export function LogRow({ last, animate, children }: { last: boolean; animate: boolean; children: ReactNode }) {
  return (
    <li className={cn("grid", animate && "bui-row-reveal")}>
      <div className="relative min-h-0 overflow-hidden pl-5">
        <RowConnector last={last} animate={animate} />
        <div className="py-1">{children}</div>
      </div>
    </li>
  );
}
