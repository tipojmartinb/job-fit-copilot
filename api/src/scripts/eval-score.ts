import { LlmError } from '../llm/llm.error.js';
import type { EvalExpectation } from './eval-fixtures.js';

export type Recommendation = 'apply' | 'apply_with_caveats' | 'skip';
type Verdict = 'covered' | 'partial' | 'missing';

export interface ActualFlag {
  code: string;
  severity: string;
}

/** What the real pipeline produced for one fixture. */
export interface ActualOutcome {
  recommendation: Recommendation;
  flags: ActualFlag[];
  scorePct: number | null;
  counts: { covered: number; partial: number; missing: number };
  requirements: { name: string; importance: string; verdict: Verdict }[];
  /** Differences with `<name>.expected.json` (informational). */
  extractionMismatches: string[];
  models: string[];
}

export interface FlagCheck {
  code: string;
  /** null: any severity is acceptable. */
  expectedSeverity: string[] | null;
  actualSeverity: string | null;
  status: 'pass' | 'missing' | 'wrong_severity';
}

/** One fixture, compared with its expectations. */
export interface FixtureEvaluation {
  name: string;
  status: 'evaluated' | 'error';
  message: string | null;
  models: string[];
  recommendation: {
    expected: Recommendation[] | null;
    actual: Recommendation | null;
    /** null: the fixture states no expected recommendation. */
    pass: boolean | null;
  };
  flags: {
    checks: FlagCheck[];
    unexpected: ActualFlag[];
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    pass: boolean;
  };
  extraction: { mismatches: string[]; pass: boolean | null };
  /** Verdict counts and score: INDICATIVE, never part of a pass/fail decision. */
  indicative: {
    scorePct: number | null;
    covered: number;
    partial: number;
    missing: number;
    requirements: ActualOutcome['requirements'];
  } | null;
}

const asList = <T>(value: T | readonly T[] | undefined): T[] | null =>
  value === undefined ? null : Array.isArray(value) ? [...value] : [value as T];

/** Compares what the pipeline produced with what the fixture expects. */
export function compareFixture(
  name: string,
  expected: EvalExpectation,
  actual: ActualOutcome,
): FixtureEvaluation {
  const allowed = asList<Recommendation>(expected.recommendation);

  const checks: FlagCheck[] = expected.flags.map((want) => {
    const raised = actual.flags.find((flag) => flag.code === want.code);
    const expectedSeverity = asList<string>(want.severity);
    const status: FlagCheck['status'] =
      raised === undefined
        ? 'missing'
        : expectedSeverity === null ||
            expectedSeverity.includes(raised.severity)
          ? 'pass'
          : 'wrong_severity';
    return {
      code: want.code,
      expectedSeverity,
      actualSeverity: raised?.severity ?? null,
      status,
    };
  });
  const expectedCodes = new Set(expected.flags.map((flag) => flag.code));
  const unexpected = actual.flags.filter(
    (flag) => !expectedCodes.has(flag.code as never),
  );
  const truePositives = checks.filter((c) => c.status === 'pass').length;
  const wrongSeverity = checks.filter(
    (c) => c.status === 'wrong_severity',
  ).length;
  const missing = checks.filter((c) => c.status === 'missing').length;
  const falsePositives = unexpected.length + wrongSeverity;
  const falseNegatives = missing + wrongSeverity;

  return {
    name,
    status: 'evaluated',
    message: null,
    models: actual.models,
    recommendation: {
      expected: allowed,
      actual: actual.recommendation,
      pass: allowed === null ? null : allowed.includes(actual.recommendation),
    },
    flags: {
      checks,
      unexpected,
      truePositives,
      falsePositives,
      falseNegatives,
      pass: falsePositives === 0 && falseNegatives === 0,
    },
    extraction: {
      mismatches: actual.extractionMismatches,
      pass: actual.extractionMismatches.length === 0,
    },
    indicative: {
      scorePct: actual.scorePct,
      ...actual.counts,
      requirements: actual.requirements,
    },
  };
}

/** A fixture whose run failed on its own (e.g. invalid model output). */
export function failedFixture(
  name: string,
  expected: EvalExpectation,
  message: string,
  models: string[],
): FixtureEvaluation {
  const allowed = asList<Recommendation>(expected.recommendation);
  return {
    name,
    status: 'error',
    message,
    models,
    recommendation: {
      expected: allowed,
      actual: null,
      pass: allowed === null ? null : false,
    },
    flags: {
      checks: expected.flags.map((want) => ({
        code: want.code,
        expectedSeverity: asList<string>(want.severity),
        actualSeverity: null,
        status: 'missing' as const,
      })),
      unexpected: [],
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: expected.flags.length,
      pass: expected.flags.length === 0,
    },
    extraction: { mismatches: [], pass: null },
    indicative: null,
  };
}

interface Rate {
  passed: number;
  total: number;
  /** One decimal; null when nothing was measured. */
  ratePct: number | null;
}

export interface Aggregate {
  fixtures: number;
  errored: number;
  recommendation: Rate;
  flags: {
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    precisionPct: number | null;
    recallPct: number | null;
    fixturesPassed: number;
    fixturesTotal: number;
  };
  extraction: Rate;
}

export interface Thresholds {
  minFlagsPct: number;
  minRecommendationPct: number;
}

const pct = (part: number, total: number): number | null =>
  total === 0 ? null : Math.round((part / total) * 1000) / 10;

const rate = (passed: number, total: number): Rate => ({
  passed,
  total,
  ratePct: pct(passed, total),
});

/**
 * Rates over every fixture. Only the deterministic checks (flags,
 * recommendation) and the informational extraction facts are counted; the
 * verdicts never enter.
 */
export function aggregate(
  evaluations: readonly FixtureEvaluation[],
): Aggregate {
  const sum = (pick: (e: FixtureEvaluation) => number) =>
    evaluations.reduce((total, e) => total + pick(e), 0);
  const tp = sum((e) => e.flags.truePositives);
  const fp = sum((e) => e.flags.falsePositives);
  const fn = sum((e) => e.flags.falseNegatives);
  const measured = (pick: (e: FixtureEvaluation) => boolean | null) => {
    const results = evaluations.map(pick).filter((r) => r !== null);
    return rate(results.filter(Boolean).length, results.length);
  };
  return {
    fixtures: evaluations.length,
    errored: evaluations.filter((e) => e.status === 'error').length,
    recommendation: measured((e) => e.recommendation.pass),
    flags: {
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      precisionPct: pct(tp, tp + fp),
      recallPct: pct(tp, tp + fn),
      fixturesPassed: evaluations.filter((e) => e.flags.pass).length,
      fixturesTotal: evaluations.length,
    },
    extraction: measured((e) => e.extraction.pass),
  };
}

/** `part / total >= minPct`, exact (no rounding); nothing measured passes. */
const reaches = (part: number, total: number, minPct: number) =>
  total === 0 || part * 100 >= minPct * total;

export interface ThresholdResult {
  flagsOk: boolean;
  recommendationOk: boolean;
  passed: boolean;
}

/** Flags need precision AND recall at the threshold; then the recommendation. */
export function meetsThresholds(
  summary: Aggregate,
  thresholds: Thresholds,
): ThresholdResult {
  const {
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
  } = summary.flags;
  const flagsOk =
    reaches(tp, tp + fp, thresholds.minFlagsPct) &&
    reaches(tp, tp + fn, thresholds.minFlagsPct);
  const recommendationOk = reaches(
    summary.recommendation.passed,
    summary.recommendation.total,
    thresholds.minRecommendationPct,
  );
  return { flagsOk, recommendationOk, passed: flagsOk && recommendationOk };
}

/** 0 when the deterministic checks meet the thresholds, 1 otherwise. */
export function exitCodeFor(summary: Aggregate, thresholds: Thresholds): 0 | 1 {
  return meetsThresholds(summary, thresholds).passed ? 0 : 1;
}

export type Failure =
  | { kind: 'infrastructure'; message: string }
  | { kind: 'fixture'; message: string };

/**
 * Tells a failure of the environment (LLM unavailable, database down, ...: the
 * run stops, exit code 2) from a failure of one fixture (the model answered
 * with unusable output: that fixture counts as failed). Messages never include
 * raw provider or driver text: LlmError messages are built from safe parts and
 * any other error is reported by its class name only.
 */
export function classifyFailure(error: unknown): Failure {
  if (error instanceof LlmError) {
    if (error.kind === 'invalid_output' || error.kind === 'empty_response') {
      return { kind: 'fixture', message: `${error.kind}: ${error.message}` };
    }
    return {
      kind: 'infrastructure',
      message: `LLM unavailable (${error.kind}): ${error.message}`,
    };
  }
  const name = error instanceof Error ? error.name : 'unknown error';
  return {
    kind: 'infrastructure',
    message: `Unexpected error (${name}). Is the database running and migrated (docker compose up -d --wait, npm run migration:run)?`,
  };
}
