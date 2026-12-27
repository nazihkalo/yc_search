import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import Link from "next/link";

import { MainNav } from "../components/main-nav";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { SECTORS } from "../../../lib/stack/sectors";
import { Analytics } from "../components/analytics";
import { Command } from "../components/command";
import { Mark } from "../components/mark";
import { McpLink } from "../components/mcp-link";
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
          <MainNav />
          <McpLink />
          <ThemeToggle />
        </header>
        <main id="main">{children}</main>
        <footer className="foot">
          <p>Counts reflect public evidence, not market share.</p>
          <nav aria-label="More pages"><Link href="/method">How this is collected</Link><Link href="/find">Find companies by tool</Link><Link href="/compare">Compare companies</Link><Link href="/agents">Connect your agent</Link></nav>
        </footer>
        <Analytics projectKey={process.env.POSTHOG_PROJECT_KEY || ""} host={process.env.POSTHOG_HOST || "https://us.i.posthog.com"} />
      </body>
    </html>
  );
}
