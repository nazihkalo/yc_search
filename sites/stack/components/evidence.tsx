import { strongestPerKind } from "../../../lib/stack/company-rows";
import { isStale, monthLabel, STRENGTH_LABEL, STRENGTH_NOTE, strengthOf } from "../../../lib/stack/freshness";
import { EVIDENCE_LABEL } from "../../../lib/stack/evidence-kinds";
import type { Evidence } from "../../../lib/stack/queries";

const safeUrl = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

/** How far to trust the pair: three marks and a word, so it never rests on color alone. */
export function StrengthMark({ evidence }: { evidence: Pick<Evidence, "kind">[] }) {
  const strength = strengthOf(evidence);
  return <span className={`strength ${strength}`} title={STRENGTH_NOTE[strength]}><span aria-hidden="true"><i /><i /><i /></span>{STRENGTH_LABEL[strength]}</span>;
}

/** One link per kind of source, strongest first, each with the month the source was last seen naming the tool. */
export function EvidenceLinks({ evidence }: { evidence: Pick<Evidence, "kind" | "url" | "text" | "seenAt">[] }) {
  return (
    <span className="evidence">
      <StrengthMark evidence={evidence} />
      {strongestPerKind(evidence).map((item) => {
        const url = safeUrl(item.url);
        const old = isStale(item.seenAt);
        return (
          <span key={item.kind}>
            {url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow" title={item.text ?? undefined}>{EVIDENCE_LABEL[item.kind]}</a> : EVIDENCE_LABEL[item.kind]}{" "}
            <time dateTime={item.seenAt} className={old ? "old" : undefined} title={old ? "Last seen over a year ago, so this may no longer hold" : "When this source was last seen naming the tool"}>{old ? "last seen " : "seen "}{monthLabel(item.seenAt)}</time>
          </span>
        );
      })}
    </span>
  );
}
