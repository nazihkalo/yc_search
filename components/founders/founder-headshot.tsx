import { nodeColorFor } from "../../lib/colors";
import { cn } from "../../lib/utils";

const SIZES = {
  sm: "size-10 rounded-xl text-xs",
  md: "size-14 rounded-2xl text-sm",
  lg: "size-28 rounded-3xl text-2xl sm:size-32",
} as const;

/** A founder or partner photo, falling back to colored initials. */
export function FounderHeadshot({
  name,
  src,
  size = "md",
  className,
}: {
  name: string;
  src: string | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={`${name} photo`}
        className={cn(SIZES[size], "shrink-0 border border-border/60 bg-background/60 object-cover shadow-sm", className)}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    );
  }
  const color = nodeColorFor(name);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div
      className={cn(SIZES[size], "flex shrink-0 items-center justify-center border border-border/60 font-semibold shadow-sm", className)}
      style={{ backgroundColor: `color-mix(in oklch, ${color} 22%, transparent)`, color }}
      aria-hidden
    >
      {initials || "·"}
    </div>
  );
}
