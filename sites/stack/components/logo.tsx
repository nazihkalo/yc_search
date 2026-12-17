import { vendorLogoUrl } from "../../../lib/vendor-logo";

/** Favicons are decorative here: the name always sits beside them. */
export function Logo({ domain, size = 20 }: { domain: string | null; size?: number }) {
  const src = vendorLogoUrl(domain, 64);
  return (
    <span className="logo" style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" /> : null}
    </span>
  );
}
