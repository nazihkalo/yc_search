import { readFile } from "node:fs/promises";
import path from "node:path";

import { ImageResponse } from "next/og";

import { BRAND } from "./brand";
import { MARK_COLORS } from "./components/mark";

// Share images: ink on paper, the mark and wordmark, a condensed title, and the site's yellow ranking bars.
export const OG_SIZE = { width: 1200, height: 630 };
const INK = MARK_COLORS.ink, SOFT = "#5b645d", WASH = "#f3f5f3", RULE = "#d9deda", YELLOW = MARK_COLORS.yellow;

let fonts: Promise<{ name: string; data: Buffer; weight: 500 | 800 }[]> | null = null;
function loadFonts() {
  // Dev and `next start` run from the repo root; the second path covers running from sites/stack.
  const read = async (file: string) => {
    for (const dir of [path.join(process.cwd(), "sites/stack/assets/fonts"), path.join(process.cwd(), "assets/fonts")]) {
      try { return await readFile(path.join(dir, file)); } catch { /* try the next location */ }
    }
    throw new Error(`Share image font missing: ${file}`);
  };
  fonts ??= Promise.all([
    read("archivo-condensed-800.ttf").then((data) => ({ name: "Archivo Condensed", data, weight: 800 as const })),
    read("archivo-500.ttf").then((data) => ({ name: "Archivo", data, weight: 500 as const })),
  ]).catch((error) => { fonts = null; throw error; });
  return fonts;
}

function MarkImage({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="5" fill={INK} />
      <rect x="5" y="6" width="22" height="6" rx="1" fill={YELLOW} />
      <rect x="5" y="14" width="15" height="6" rx="1" fill={MARK_COLORS.paper} />
      <rect x="5" y="22" width="9" height="6" rx="1" fill={MARK_COLORS.paper} />
    </svg>
  );
}

export type ShareBar = { name: string; value: number; label: string };

/** A 1200×630 card. `bars` are drawn like the site's ranking, longest first; `chips` are plain names. */
export async function shareImage({ eyebrow, title, subtitle, bars = [], chips = [] }: { eyebrow?: string; title: string; subtitle?: string; bars?: ShareBar[]; chips?: string[] }) {
  const max = Math.max(1, ...bars.map((bar) => bar.value));
  const titleSize = title.length > 34 ? 64 : title.length > 22 ? 76 : 92;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", color: INK, padding: "52px 64px", fontFamily: "Archivo" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <MarkImage size={44} />
          <div style={{ fontFamily: "Archivo Condensed", fontSize: 32, letterSpacing: -0.5 }}>{BRAND.name}</div>
        </div>
        <div style={{ display: "flex", flex: 1, gap: 56, marginTop: 44 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: bars.length ? 1.05 : 1, justifyContent: "center" }}>
            {eyebrow ? <div style={{ fontSize: 26, color: SOFT, marginBottom: 14 }}>{eyebrow}</div> : null}
            <div style={{ fontFamily: "Archivo Condensed", fontSize: titleSize, lineHeight: 1.0, letterSpacing: -1.5 }}>{title}</div>
            {subtitle ? <div style={{ fontSize: 28, color: SOFT, marginTop: 22, lineHeight: 1.3 }}>{subtitle}</div> : null}
            {chips.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 28 }}>
                {chips.slice(0, 10).map((chip) => <div key={chip} style={{ fontSize: 22, padding: "6px 14px", background: WASH, borderRadius: 4 }}>{chip}</div>)}
              </div>
            ) : null}
          </div>
          {bars.length ? (
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", flex: 0.95, gap: 14, borderLeft: `2px solid ${INK}`, paddingLeft: 40 }}>
              {bars.slice(0, 5).map((bar) => (
                <div key={bar.name} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24 }}>
                    <span>{bar.name}</span><span style={{ color: SOFT }}>{bar.label}</span>
                  </div>
                  <div style={{ display: "flex", height: 18, background: WASH, borderRadius: 3 }}>
                    <div style={{ width: `${Math.max(3, (bar.value / max) * 100)}%`, background: YELLOW, borderRadius: 3 }} />
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", borderTop: `1px solid ${RULE}`, paddingTop: 18, fontSize: 22, color: SOFT }}>
          {BRAND.tagline}
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: await loadFonts(), headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } },
  );
}
