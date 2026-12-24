"use client";

import { useState } from "react";

import { cn } from "../lib/utils";
import { vendorLogoUrl } from "../lib/vendor-logo";

/** The logo a source gave us, else the site's icon, else initials. Each one that fails to load gives way to the next. */
export function CompanyLogo({ name, src, website, className }: { name: string; src: string | null; website: string | null; className?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const icon = vendorLogoUrl(website, 128);
  const current = [src, icon].find((url): url is string => Boolean(url) && !failed.includes(url!));
  const fail = (url: string) => setFailed((urls) => urls.includes(url) ? urls : [...urls, url]);
  return (
    <div className={cn("flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/70 bg-muted text-xs text-muted-foreground", className)}>
      {current ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={current}
          src={current}
          alt={`${name} logo`}
          className={cn("size-full", current === src ? "object-cover" : "object-contain p-[15%]")}
          loading="lazy"
          // An image that failed before the page became interactive fires no error event.
          ref={(image) => { if (image?.complete && image.naturalWidth === 0) fail(current); }}
          onError={() => fail(current)}
        />
      ) : name.slice(0, 2).toUpperCase()}
    </div>
  );
}
