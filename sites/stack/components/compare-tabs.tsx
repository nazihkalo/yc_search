import Link from "next/link";

/** Tools and companies are compared on two pages that read as one. */
export function CompareTabs({ current }: { current: "tools" | "companies" }) {
  return (
    <nav className="tabs" aria-label="What to compare">
      <Link href="/versus" aria-current={current === "tools" ? "page" : undefined}>Tools</Link>
      <Link href="/compare" aria-current={current === "companies" ? "page" : undefined}>Companies</Link>
    </nav>
  );
}
