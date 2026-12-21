// Which companies' stacks overlap most with one company's. Kept free of the database so it can be tested.

/** Another company: tools shared with this one, its own tool count, and the same two sums weighted by how uncommon each tool is. */
export type OverlapCandidate = { id: number; shared: number; total: number; sharedWeight: number; totalWeight: number };
export type OverlapRank = OverlapCandidate & { score: number };

/** A company needs this many categorised tools before its overlaps are ranked: three shared of three says little. */
export const OVERLAP_MIN_TOOLS = 5;
/** Another company needs this many tools in common to be listed. */
export const OVERLAP_MIN_SHARED = 3;

/**
 * The closest stacks, closest first: shared tools over the two stacks combined, each tool weighted by how few companies use it.
 * So two companies sharing a rare tool rank above two sharing only what nearly everyone uses,
 * and a company with a hundred tools does not win by sharing ten of them.
 */
export function rankOverlap(candidates: OverlapCandidate[], own: { tools: number; weight: number }, limit = 8): OverlapRank[] {
  if (own.tools < OVERLAP_MIN_TOOLS) return [];
  return candidates.filter((candidate) => candidate.shared >= OVERLAP_MIN_SHARED)
    .map((candidate) => {
      const combined = own.weight + candidate.totalWeight - candidate.sharedWeight;
      return { ...candidate, score: combined > 0 ? candidate.sharedWeight / combined : 0 };
    })
    .sort((a, b) => b.score - a.score || b.shared - a.shared || a.id - b.id).slice(0, limit);
}
