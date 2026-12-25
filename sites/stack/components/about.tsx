import type { About } from "../../../lib/stack/about";

/** The business in brief: its site, then whatever it has published about itself. */
export function AboutFacts({ host, about }: { host: string | null; about: About | null }) {
  if (!host && !about?.facts.length && !about?.links.length) return null;
  return (
    <dl className="about">
      {host ? <div><dt>Website</dt><dd><a href={`https://${host}`} target="_blank" rel="noopener noreferrer">{host}</a></dd></div> : null}
      {about?.facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
      {about?.links.length ? <div><dt>Links</dt><dd className="about-links">{about.links.map((link) => <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>)}</dd></div> : null}
    </dl>
  );
}
