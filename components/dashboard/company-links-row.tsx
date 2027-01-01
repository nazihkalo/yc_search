"use client";

import Image from "next/image";
import { BookOpen, Briefcase, Github, Globe, Linkedin, MessagesSquare, Youtube, type LucideIcon } from "lucide-react";

import type { CompanyLink } from "../../lib/company-links";
import { cn } from "../../lib/utils";

/** Drawn in the text color, so it shows on light and dark. */
function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

const ICON_BY_LABEL: Record<string, LucideIcon> = { YouTube: Youtube, Discord: MessagesSquare, Careers: Briefcase, Docs: BookOpen };

function LinkIcon({ link, compact }: { link: CompanyLink; compact: boolean }) {
  const className = cn("size-3.5 shrink-0", compact && "size-3");
  if (link.kind === "yc") return <Image src="/logos/yc.svg" alt="" width={14} height={14} className={cn(className, "rounded-[3px]")} aria-hidden="true" />;
  if (link.kind === "x") return <XLogo className={className} />;
  const Icon = link.kind === "linkedin" ? Linkedin : link.kind === "github" ? Github : ICON_BY_LABEL[link.label] ?? Globe;
  return <Icon className={className} aria-hidden="true" />;
}

export function CompanyLinksRow({
  links,
  compact = false,
}: {
  links: CompanyLink[];
  compact?: boolean;
}) {
  if (links.length === 0) {
    return <span className="text-xs text-muted-foreground">No external links</span>;
  }

  return (
    <div className={cn("flex flex-wrap gap-2", compact && "gap-1.5")}>
      {links.map((link) => (
        <a
          key={`${link.kind}-${link.url}`}
          href={link.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${link.label} (${link.url})`}
          title={link.label}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/70 px-3 py-1 text-sm text-foreground/80 transition hover:border-primary/40 hover:text-foreground",
            compact && "px-2 py-1 text-[11px]",
          )}
        >
          <LinkIcon link={link} compact={compact} />
          {!compact ? <span>{link.label}</span> : null}
        </a>
      ))}
    </div>
  );
}
