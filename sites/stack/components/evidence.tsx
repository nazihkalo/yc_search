import { strongestPerKind } from "../../../lib/stack/company-rows";
import { EVIDENCE_LABEL } from "../../../lib/stack/evidence-kinds";
import type { Evidence } from "../../../lib/stack/queries";

const safeUrl = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

/** One link per kind of source, strongest first. */
export function EvidenceLinks({ evidence }: { evidence: Pick<Evidence, "kind" | "url" | "text">[] }) {
  return (
    <span className="evidence">
      {strongestPerKind(evidence).map((item) => {
        const url = safeUrl(item.url);
        return url
          ? <a key={item.kind} href={url} target="_blank" rel="noopener noreferrer nofollow" title={item.text ?? undefined}>{EVIDENCE_LABEL[item.kind]}</a>
          : <span key={item.kind}>{EVIDENCE_LABEL[item.kind]}</span>;
      })}
    </span>
  );
}
