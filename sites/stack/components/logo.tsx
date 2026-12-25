import { logoDomain } from "../../../lib/stack/logo-domains";
import { vendorLogoUrl } from "../../../lib/vendor-logo";

/** Favicons are decorative here: the name always sits beside them. Pass a tool's name, so one with no domain on record still gets its logo or its initial. */
export function Logo({ domain, tool, size = 20 }: { domain: string | null; tool?: string; size?: number }) {
  const src = vendorLogoUrl(tool ? logoDomain(tool, domain) : domain, 64);
  return (
    <span className="logo" style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" /> : tool ? <b style={{ fontSize: Math.round(size * 0.6) }}>{[...tool.trim()][0]?.toUpperCase()}</b> : null}
    </span>
  );
}
