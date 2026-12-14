import type { FlagSeverity } from './flags.js';

export type Verdict = 'covered' | 'partial' | 'missing';
export type Importance = 'required' | 'preferred';
export type Recommendation = 'apply' | 'apply_with_caveats' | 'skip';

export interface VerdictItem {
  verdict: Verdict;
  importance: Importance;
}

export interface Score {
  covered: number;
  partial: number;
  missing: number;
  /** 0-100 with one decimal; null when there are no requirements. */
  scorePct: number | null;
}

const VERDICT_POINTS: Record<Verdict, number> = {
  covered: 1,
  partial: 0.5,
  missing: 0,
};
const IMPORTANCE_WEIGHT: Record<Importance, number> = {
  required: 2,
  preferred: 1,
};

/** Score above which the recommendation is "apply". */
export const APPLY_THRESHOLD = 75;
/** Score from which the recommendation is at least "apply with caveats". */
export const CAVEATS_THRESHOLD = 50;

/**
 * Deterministic score (ADR-022): covered 1, partial 0.5, missing 0, weighted
 * required 2 and preferred 1; the percentage is the weighted sum over the
 * total weight, rounded to one decimal. The LLM never produces a number.
 */
export function scoreVerdicts(items: readonly VerdictItem[]): Score {
  const counts = { covered: 0, partial: 0, missing: 0 };
  let earned = 0;
  let total = 0;
  for (const { verdict, importance } of items) {
    counts[verdict]++;
    earned += VERDICT_POINTS[verdict] * IMPORTANCE_WEIGHT[importance];
    total += IMPORTANCE_WEIGHT[importance];
  }
  return {
    ...counts,
    scorePct: total === 0 ? null : Math.round((earned / total) * 1000) / 10,
  };
}

/**
 * `skip` when any flag is a blocker; otherwise `apply` from 75, and
 * `apply_with_caveats` from 50 or when any flag is a warning; else `skip`.
 * Without a score (no requirements) only the flags decide.
 */
export function recommend(
  scorePct: number | null,
  flags: readonly { severity: FlagSeverity }[],
): Recommendation {
  if (flags.some((flag) => flag.severity === 'blocker')) return 'skip';
  if (scorePct !== null && scorePct >= APPLY_THRESHOLD) return 'apply';
  if (
    (scorePct !== null && scorePct >= CAVEATS_THRESHOLD) ||
    flags.some((flag) => flag.severity === 'warning')
  ) {
    return 'apply_with_caveats';
  }
  return 'skip';
}
