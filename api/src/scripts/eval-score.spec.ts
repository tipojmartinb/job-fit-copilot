import { LlmError } from '../llm/llm.error.js';
import type { EvalExpectation } from './eval-fixtures.js';
import {
  aggregate,
  classifyFailure,
  compareFixture,
  exitCodeFor,
  failedFixture,
  meetsThresholds,
  type ActualOutcome,
  type FixtureEvaluation,
} from './eval-score.js';

const THRESHOLDS = { minFlagsPct: 100, minRecommendationPct: 80 };

function outcome(over: Partial<ActualOutcome> = {}): ActualOutcome {
  return {
    recommendation: 'skip',
    flags: [],
    scorePct: 80,
    counts: { covered: 4, partial: 1, missing: 1 },
    requirements: [
      { name: 'Node.js', importance: 'required', verdict: 'covered' },
    ],
    extractionMismatches: [],
    models: ['model-a'],
    ...over,
  };
}

const expectation = (over: Partial<EvalExpectation> = {}): EvalExpectation => ({
  recommendation: 'skip',
  flags: [],
  ...over,
});

describe('compareFixture: recommendation', () => {
  it('passes when the actual recommendation is the expected one', () => {
    const result = compareFixture('f', expectation(), outcome());

    expect(result.recommendation).toEqual({
      expected: ['skip'],
      actual: 'skip',
      pass: true,
    });
  });

  it('accepts any of several allowed recommendations', () => {
    const allowed = expectation({
      recommendation: ['apply', 'apply_with_caveats'],
    });

    expect(
      compareFixture(
        'f',
        allowed,
        outcome({ recommendation: 'apply_with_caveats' }),
      ).recommendation.pass,
    ).toBe(true);
    expect(
      compareFixture('f', allowed, outcome({ recommendation: 'skip' }))
        .recommendation,
    ).toEqual({
      expected: ['apply', 'apply_with_caveats'],
      actual: 'skip',
      pass: false,
    });
  });

  it('is not measured when the fixture states no expected recommendation', () => {
    const result = compareFixture(
      'f',
      expectation({ recommendation: undefined }),
      outcome(),
    );

    expect(result.recommendation).toEqual({
      expected: null,
      actual: 'skip',
      pass: null,
    });
  });
});

describe('compareFixture: flags', () => {
  const blocker = { code: 'us_only', severity: 'blocker' } as const;

  it('passes an expected flag raised with the expected severity', () => {
    const result = compareFixture(
      'f',
      expectation({ flags: [blocker] }),
      outcome({ flags: [{ code: 'us_only', severity: 'blocker' }] }),
    );

    expect(result.flags).toMatchObject({
      checks: [
        {
          code: 'us_only',
          expectedSeverity: ['blocker'],
          actualSeverity: 'blocker',
          status: 'pass',
        },
      ],
      unexpected: [],
      truePositives: 1,
      falsePositives: 0,
      falseNegatives: 0,
      pass: true,
    });
  });

  it('accepts any severity when none is stated and any of several listed', () => {
    const result = compareFixture(
      'f',
      expectation({
        flags: [
          { code: 'us_only' },
          { code: 'timezone_overlap', severity: ['info', 'warning'] },
        ],
      }),
      outcome({
        flags: [
          { code: 'us_only', severity: 'warning' },
          { code: 'timezone_overlap', severity: 'warning' },
        ],
      }),
    );

    expect(result.flags.pass).toBe(true);
    expect(result.flags.checks.map((c) => c.expectedSeverity)).toEqual([
      null,
      ['info', 'warning'],
    ]);
  });

  it('reports an expected flag that was not raised as a false negative', () => {
    const result = compareFixture(
      'f',
      expectation({ flags: [blocker] }),
      outcome(),
    );

    expect(result.flags).toMatchObject({
      checks: [{ code: 'us_only', actualSeverity: null, status: 'missing' }],
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: 1,
      pass: false,
    });
  });

  it('counts a wrong severity as one false negative and one false positive', () => {
    const result = compareFixture(
      'f',
      expectation({ flags: [blocker] }),
      outcome({ flags: [{ code: 'us_only', severity: 'info' }] }),
    );

    expect(result.flags).toMatchObject({
      checks: [{ status: 'wrong_severity', actualSeverity: 'info' }],
      truePositives: 0,
      falsePositives: 1,
      falseNegatives: 1,
      pass: false,
    });
  });

  it('reports a raised flag nobody expected as a false positive', () => {
    const result = compareFixture(
      'f',
      expectation({ flags: [] }),
      outcome({ flags: [{ code: 'timezone_unparsed', severity: 'info' }] }),
    );

    expect(result.flags).toMatchObject({
      checks: [],
      unexpected: [{ code: 'timezone_unparsed', severity: 'info' }],
      truePositives: 0,
      falsePositives: 1,
      falseNegatives: 0,
      pass: false,
    });
  });

  it('passes when no flag is expected and none is raised', () => {
    expect(compareFixture('f', expectation(), outcome()).flags.pass).toBe(true);
  });
});

describe('compareFixture: extraction and indicative data', () => {
  it('reports extraction mismatches without touching the deterministic checks', () => {
    const result = compareFixture(
      'f',
      expectation(),
      outcome({
        extractionMismatches: ['minYearsExperience: expected 6, got 5'],
      }),
    );

    expect(result.extraction).toEqual({
      mismatches: ['minYearsExperience: expected 6, got 5'],
      pass: false,
    });
    expect(result.recommendation.pass).toBe(true);
    expect(result.flags.pass).toBe(true);
  });

  it('keeps the verdicts as indicative data and the models that answered', () => {
    const result = compareFixture('f', expectation(), outcome());

    expect(result.name).toBe('f');
    expect(result.status).toBe('evaluated');
    expect(result.models).toEqual(['model-a']);
    expect(result.indicative).toEqual({
      scorePct: 80,
      covered: 4,
      partial: 1,
      missing: 1,
      requirements: [
        { name: 'Node.js', importance: 'required', verdict: 'covered' },
      ],
    });
  });
});

describe('failedFixture', () => {
  it('fails the recommendation and every expected flag, with the message', () => {
    const result = failedFixture(
      'f',
      expectation({
        recommendation: 'skip',
        flags: [{ code: 'us_only' }, { code: 'work_authorization' }],
      }),
      'invalid_output: bad json',
      ['model-a'],
    );

    expect(result).toMatchObject({
      name: 'f',
      status: 'error',
      message: 'invalid_output: bad json',
      models: ['model-a'],
      indicative: null,
      recommendation: { expected: ['skip'], actual: null, pass: false },
      flags: {
        truePositives: 0,
        falsePositives: 0,
        falseNegatives: 2,
        pass: false,
      },
    });
  });

  it('does not measure a recommendation the fixture does not state', () => {
    const result = failedFixture(
      'f',
      expectation({ recommendation: undefined }),
      'm',
      [],
    );

    expect(result.recommendation.pass).toBeNull();
  });
});

function evaluated(
  rec: boolean | null,
  flags: { tp: number; fp: number; fn: number },
  over: Partial<FixtureEvaluation> = {},
): FixtureEvaluation {
  return {
    name: 'f',
    status: 'evaluated',
    message: null,
    models: [],
    recommendation: { expected: ['skip'], actual: 'skip', pass: rec },
    flags: {
      checks: [],
      unexpected: [],
      truePositives: flags.tp,
      falsePositives: flags.fp,
      falseNegatives: flags.fn,
      pass: flags.fp === 0 && flags.fn === 0,
    },
    extraction: { mismatches: [], pass: true },
    indicative: null,
    ...over,
  };
}

describe('aggregate', () => {
  it('computes recommendation accuracy over the fixtures that state one', () => {
    const result = aggregate([
      evaluated(true, { tp: 0, fp: 0, fn: 0 }),
      evaluated(false, { tp: 0, fp: 0, fn: 0 }),
      evaluated(null, { tp: 0, fp: 0, fn: 0 }),
      evaluated(true, { tp: 0, fp: 0, fn: 0 }),
    ]);

    expect(result.fixtures).toBe(4);
    expect(result.recommendation).toEqual({
      passed: 2,
      total: 3,
      ratePct: 66.7,
    });
  });

  it('computes flag precision, recall and fixtures with exactly the expected flags', () => {
    const result = aggregate([
      evaluated(true, { tp: 3, fp: 1, fn: 0 }),
      evaluated(true, { tp: 1, fp: 0, fn: 2 }),
      evaluated(true, { tp: 0, fp: 0, fn: 0 }),
    ]);

    expect(result.flags).toEqual({
      truePositives: 4,
      falsePositives: 1,
      falseNegatives: 2,
      precisionPct: 80,
      recallPct: 66.7,
      fixturesPassed: 1,
      fixturesTotal: 3,
    });
  });

  it('has no rate when there is nothing to measure', () => {
    const result = aggregate([evaluated(null, { tp: 0, fp: 0, fn: 0 })]);

    expect(result.recommendation.ratePct).toBeNull();
    expect(result.flags.precisionPct).toBeNull();
    expect(result.flags.recallPct).toBeNull();
  });

  it('counts errored fixtures and extraction mismatches', () => {
    const result = aggregate([
      failedFixture(
        'a',
        expectation({ flags: [{ code: 'us_only' }] }),
        'm',
        [],
      ),
      evaluated(true, { tp: 0, fp: 0, fn: 0 }),
      evaluated(
        true,
        { tp: 0, fp: 0, fn: 0 },
        {
          extraction: { mismatches: ['x'], pass: false },
        },
      ),
    ]);

    expect(result.errored).toBe(1);
    expect(result.recommendation).toEqual({
      passed: 2,
      total: 3,
      ratePct: 66.7,
    });
    expect(result.flags.recallPct).toBe(0);
    expect(result.extraction).toEqual({ passed: 1, total: 2, ratePct: 50 });
  });
});

describe('meetsThresholds and exitCodeFor', () => {
  const perfect = [
    evaluated(true, { tp: 2, fp: 0, fn: 0 }),
    evaluated(true, { tp: 0, fp: 0, fn: 0 }),
  ];

  it('exits 0 when flags are perfect and the recommendation reaches the threshold', () => {
    const summary = aggregate(perfect);

    expect(meetsThresholds(summary, THRESHOLDS)).toEqual({
      flagsOk: true,
      recommendationOk: true,
      passed: true,
    });
    expect(exitCodeFor(summary, THRESHOLDS)).toBe(0);
  });

  it('exits 1 on a single missed or unexpected flag at the default 100%', () => {
    expect(
      exitCodeFor(
        aggregate([...perfect, evaluated(true, { tp: 0, fp: 0, fn: 1 })]),
        THRESHOLDS,
      ),
    ).toBe(1);
    expect(
      exitCodeFor(
        aggregate([...perfect, evaluated(true, { tp: 0, fp: 1, fn: 0 })]),
        THRESHOLDS,
      ),
    ).toBe(1);
  });

  it('accepts a lower flag threshold when asked to', () => {
    const summary = aggregate([evaluated(true, { tp: 9, fp: 0, fn: 1 })]);

    expect(exitCodeFor(summary, { ...THRESHOLDS, minFlagsPct: 90 })).toBe(0);
    expect(exitCodeFor(summary, { ...THRESHOLDS, minFlagsPct: 91 })).toBe(1);
  });

  it('requires at least 80% recommendation accuracy by default, boundary included', () => {
    const ok = aggregate([
      ...Array.from({ length: 4 }, () =>
        evaluated(true, { tp: 0, fp: 0, fn: 0 }),
      ),
      evaluated(false, { tp: 0, fp: 0, fn: 0 }),
    ]);
    const bad = aggregate([
      ...Array.from({ length: 3 }, () =>
        evaluated(true, { tp: 0, fp: 0, fn: 0 }),
      ),
      evaluated(false, { tp: 0, fp: 0, fn: 0 }),
    ]);

    expect(exitCodeFor(ok, THRESHOLDS)).toBe(0);
    expect(exitCodeFor(bad, THRESHOLDS)).toBe(1);
    expect(meetsThresholds(bad, THRESHOLDS)).toMatchObject({
      flagsOk: true,
      recommendationOk: false,
      passed: false,
    });
  });

  it('does not round up a rate that is just below the threshold', () => {
    // 799 of 1000 is 79.9%, which must not pass an 80% threshold.
    const summary = aggregate([
      ...Array.from({ length: 799 }, () =>
        evaluated(true, { tp: 0, fp: 0, fn: 0 }),
      ),
      ...Array.from({ length: 201 }, () =>
        evaluated(false, { tp: 0, fp: 0, fn: 0 }),
      ),
    ]);

    expect(exitCodeFor(summary, THRESHOLDS)).toBe(1);
  });

  it('never lets INDICATIVE verdict differences change the exit code', () => {
    const base = compareFixture('f', expectation(), outcome());
    const allCovered = compareFixture(
      'f',
      expectation(),
      outcome({
        scorePct: 100,
        counts: { covered: 6, partial: 0, missing: 0 },
        requirements: [
          { name: 'Node.js', importance: 'required', verdict: 'covered' },
        ],
      }),
    );
    const allMissing = compareFixture(
      'f',
      expectation(),
      outcome({
        scorePct: 0,
        counts: { covered: 0, partial: 0, missing: 6 },
        requirements: [
          { name: 'Node.js', importance: 'required', verdict: 'missing' },
        ],
      }),
    );

    const codes = [base, allCovered, allMissing].map((r) =>
      exitCodeFor(aggregate([r]), THRESHOLDS),
    );

    expect(codes).toEqual([0, 0, 0]);
    expect(aggregate([allCovered])).toEqual(aggregate([allMissing]));
  });

  it('passes with nothing measurable', () => {
    expect(
      exitCodeFor(
        aggregate([evaluated(null, { tp: 0, fp: 0, fn: 0 })]),
        THRESHOLDS,
      ),
    ).toBe(0);
  });
});

describe('classifyFailure', () => {
  it.each([
    'rate_limited',
    'unavailable',
    'not_found',
    'invalid_request',
    'unknown',
  ] as const)(
    'treats an LlmError of kind %s as an infrastructure error with its safe message',
    (kind) => {
      const result = classifyFailure(new LlmError(kind, 'model x failed', 429));

      expect(result).toEqual({
        kind: 'infrastructure',
        message: `LLM unavailable (${kind}): model x failed`,
      });
    },
  );

  it.each(['invalid_output', 'empty_response'] as const)(
    'treats an LlmError of kind %s as a failure of that fixture',
    (kind) => {
      expect(classifyFailure(new LlmError(kind, 'bad answer'))).toEqual({
        kind: 'fixture',
        message: `${kind}: bad answer`,
      });
    },
  );

  it('reports any other error as infrastructure by name only, never its raw text', () => {
    const error = Object.assign(new Error('password=hunter2 refused'), {
      name: 'QueryFailedError',
    });

    const result = classifyFailure(error);

    expect(result.kind).toBe('infrastructure');
    expect(result.message).toContain('QueryFailedError');
    expect(result.message).not.toContain('hunter2');
  });

  it('handles a thrown non-error', () => {
    expect(classifyFailure('boom')).toMatchObject({ kind: 'infrastructure' });
  });
});
