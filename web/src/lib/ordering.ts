import type { Flag, MatchedRequirement, Severity } from './schemas';

const SEVERITY_RANK: Record<Severity, number> = {
  blocker: 0,
  warning: 1,
  info: 2,
};

/** Blockers first, then warnings, then info; stable within a severity. */
export function sortFlags(flags: readonly Flag[]): Flag[] {
  return flags
    .map((flag, position) => ({ flag, position }))
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.flag.severity] - SEVERITY_RANK[b.flag.severity] ||
        a.position - b.position,
    )
    .map(({ flag }) => flag);
}

/** Required requirements first, then preferred; each group in job order. */
export function sortRequirements(
  requirements: readonly MatchedRequirement[],
): MatchedRequirement[] {
  const rank = (requirement: MatchedRequirement) =>
    requirement.importance === 'required' ? 0 : 1;
  return [...requirements].sort(
    (a, b) => rank(a) - rank(b) || a.index - b.index,
  );
}
