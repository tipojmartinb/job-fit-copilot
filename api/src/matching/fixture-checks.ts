import type { Flag } from './flags.js';
import type { Recommendation } from './scoring.js';

/** The part of a match result the fixture expectations look at. */
interface CheckedResult {
  flags: readonly Flag[];
  summary: { recommendation: Recommendation };
}

const blockerCodes = (flags: readonly Flag[]) =>
  flags.filter((flag) => flag.severity === 'blocker').map((flag) => flag.code);

/**
 * What the synthetic job fixtures must produce for a candidate living in
 * Argentina and authorized only there (UTC-3), by fixture name; used by
 * `npm run match:fixtures`. Returns one message per unmet expectation (empty
 * when all are met or the fixture has none). Expectations are never tuned to
 * the output: a mismatch is reported as is.
 *
 * - `us-*`: a us_only or work_authorization blocker and the recommendation skip.
 * - `latam-*`: no blocker.
 * - `backend-node-est-hours`: a timezone_overlap flag (UTC-3 vs EST is a
 *   2-hour gap, an info flag) and no blocker.
 */
export function checkMatchExpectations(
  fixture: string,
  result: CheckedResult,
): string[] {
  const blockers = blockerCodes(result.flags);
  const mismatches: string[] = [];
  const expectNoBlocker = () => {
    if (blockers.length > 0) {
      mismatches.push(`expected no blocker, got ${blockers.join(', ')}`);
    }
  };

  if (fixture.startsWith('us-')) {
    if (!blockers.some((c) => c === 'us_only' || c === 'work_authorization')) {
      mismatches.push('expected a us_only or work_authorization blocker');
    }
    if (result.summary.recommendation !== 'skip') {
      mismatches.push(
        `expected recommendation skip, got ${result.summary.recommendation}`,
      );
    }
  } else if (fixture.startsWith('latam-')) {
    expectNoBlocker();
  } else if (fixture === 'backend-node-est-hours') {
    if (!result.flags.some((flag) => flag.code === 'timezone_overlap')) {
      mismatches.push('expected a timezone_overlap flag');
    }
    expectNoBlocker();
  }
  return mismatches;
}
