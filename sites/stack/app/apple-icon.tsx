import { ImageResponse } from "next/og";

import { MARK_COLORS } from "../components/mark";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// iOS rounds the corners itself, so the mark fills the square edge to edge.
export default function AppleIcon() {
  const { ink, paper, yellow } = MARK_COLORS;
  return new ImageResponse(
    (
      <svg width="180" height="180" viewBox="0 0 32 32">
        <rect width="32" height="32" fill={ink} />
        <rect x="5" y="6" width="22" height="6" rx="1" fill={yellow} />
        <rect x="5" y="14" width="15" height="6" rx="1" fill={paper} />
        <rect x="5" y="22" width="9" height="6" rx="1" fill={paper} />
      </svg>
    ),
    size,
  );
}
