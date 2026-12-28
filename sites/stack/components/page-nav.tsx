/** What else a long page holds beyond its main list, so none of it has to be found by scrolling. Parts missing from this page are passed as null. */
export function PageNav({ links }: { links: ({ href: string; label: string } | null)[] }) {
  const shown = links.filter((link) => link !== null);
  return shown.length ? (
    <nav className="page-nav" aria-label="On this page"><span>Jump to</span>{shown.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}</nav>
  ) : null;
}
