import { EVIDENCE_LABEL, type Evidence } from "../../../lib/stack/queries";

const safeUrl = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

/** One link per kind of source, strongest first. */
export function EvidenceLinks({ evidence }: { evidence: Evidence[] }) {
  const byKind = [...new Map([...evidence].reverse().map((item) => [item.kind, item])).values()].reverse();
  return (
    <span className="evidence">
      {byKind.map((item) => {
        const url = safeUrl(item.url);
        return url
          ? <a key={item.kind} href={url} target="_blank" rel="noopener noreferrer nofollow" title={item.text ?? undefined}>{EVIDENCE_LABEL[item.kind]}</a>
          : <span key={item.kind}>{EVIDENCE_LABEL[item.kind]}</span>;
      })}
    </span>
  );
}
