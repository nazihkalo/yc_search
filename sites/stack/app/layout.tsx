import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import Link from "next/link";

import { SearchBox } from "../components/search-box";
import { BRAND, SITE_URL } from "../brand";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  openGraph: { siteName: BRAND.name, type: "website" },
  title: { default: `${BRAND.name}: ${BRAND.tagline.toLowerCase()}`, template: `%s | ${BRAND.name}` },
  description: "The databases, models, infrastructure and tools used by leading AI and technology companies, with a public source for every entry.",
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#121412" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <Link href="/" className="wordmark">{BRAND.name}</Link>
          <SearchBox />
          <nav aria-label="Main">
            <Link href="/compare">Compare</Link>
            <Link href="/method">Method</Link>
          </nav>
        </header>
        <main id="main">{children}</main>
        <footer className="foot">
          <p>Counts reflect public evidence, not market share. <Link href="/method">How this is collected</Link></p>
        </footer>
      </body>
    </html>
  );
}
