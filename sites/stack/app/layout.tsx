import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import Link from "next/link";

import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { SECTORS } from "../../../lib/stack/sectors";
import { Analytics } from "../components/analytics";
import { Command } from "../components/command";
import { Mark } from "../components/mark";
import { THEME_SCRIPT, ThemeToggle } from "../components/theme-toggle";
import { BRAND, SITE_URL } from "../brand";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  openGraph: { siteName: BRAND.name, type: "website" },
  twitter: { card: "summary_large_image" },
  title: { default: `${BRAND.name}: ${BRAND.tagline.toLowerCase()}`, template: `%s | ${BRAND.name}` },
  description: BRAND.description,
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#121412" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <Link href="/" className="wordmark"><Mark size={26} />{BRAND.name}</Link>
          <Command categories={STACK_CATEGORIES.map(({ id, label, group }) => ({ id, label, group }))} sectors={SECTORS.map(({ id, label }) => ({ id, label }))} />
          <nav aria-label="Main">
            <Link href="/shortlist">Shortlist</Link>
            <Link href="/find">Find companies</Link>
            <Link href="/versus">Compare</Link>
            <Link href="/my-stack">My stack</Link>
            <Link href="/method">Method</Link>
          </nav>
          <ThemeToggle />
        </header>
        <main id="main">{children}</main>
        <footer className="foot">
          <p>Counts reflect public evidence, not market share. <Link href="/method">How this is collected</Link></p>
        </footer>
        <Analytics projectKey={process.env.POSTHOG_PROJECT_KEY || ""} host={process.env.POSTHOG_HOST || "https://us.i.posthog.com"} />
      </body>
    </html>
  );
}
