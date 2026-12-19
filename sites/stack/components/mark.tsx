/**
 * The brand mark: three ranked bars, the top one in the highlighter yellow. It reads as a stack,
 * as the site's ranking bars, and stays legible at favicon size. Drawn in ink, so it flips with the theme.
 */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="5" fill="var(--ink)" />
      <rect x="5" y="6" width="22" height="6" rx="1" fill="#ffe14a" />
      <rect x="5" y="14" width="15" height="6" rx="1" fill="var(--paper)" />
      <rect x="5" y="22" width="9" height="6" rx="1" fill="var(--paper)" />
    </svg>
  );
}

/** The same mark as plain colors, for images drawn outside the page (favicons, share images). */
export const MARK_COLORS = { ink: "#151a16", paper: "#eef1ee", yellow: "#ffe14a" } as const;
