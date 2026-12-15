import type { EvalExpectation } from './eval-fixtures.js';
import { buildReport, formatReport, type ReportInput } from './eval-report.js';
import {
  compareFixture,
  failedFixture,
  type ActualOutcome,
} from './eval-score.js';

const outcome = (over: Partial<ActualOutcome> = {}): ActualOutcome => ({
  recommendation: 'skip',
  flags: [{ code: 'us_only', severity: 'blocker' }],
  scorePct: 83.3,
  counts: { covered: 4, partial: 1, missing: 1 },
  requirements: [
    { name: 'Node.js', importance: 'required', verdict: 'covered' },
    { name: 'Go', importance: 'preferred', verdict: 'missing' },
  ],
  extractionMismatches: [],
  models: ['model-a'],
  ...over,
});

const expectation: EvalExpectation = {
  recommendation: 'skip',
  flags: [{ code: 'us_only', severity: 'blocker' }],
};

function input(over: Partial<ReportInput> = {}): ReportInput {
  return {
    generatedAt: '2026-12-20T10:00:00.000Z',
    candidate: {
      label: 'synthetic-alex',
      countryCode: 'AR',
      authorizedCountries: ['AR'],
      utcOffsetMinutes: -180,
    },
    configuredChain: ['model-a', 'model-b'],
    embeddingModel: 'embed-1',
    answered: [
      { model: 'model-a', calls: 2 },
      { model: 'model-b', calls: 1 },
    ],
    thresholds: { minFlagsPct: 100, minRecommendationPct: 80 },
    evaluations: [compareFixture('us-fixture', expectation, outcome())],
    ...over,
  };
}

describe('buildReport', () => {
  it('collects models, thresholds, fixtures, aggregate and the exit code', () => {
    const report = buildReport(input());

    expect(report).toMatchObject({
      generatedAt: '2026-12-20T10:00:00.000Z',
      candidate: { label: 'synthetic-alex' },
      models: {
        configuredChain: ['model-a', 'model-b'],
        embeddingModel: 'embed-1',
        answered: [
          { model: 'model-a', calls: 2 },
          { model: 'model-b', calls: 1 },
        ],
      },
      thresholds: { minFlagsPct: 100, minRecommendationPct: 80 },
      aggregate: {
        fixtures: 1,
        recommendation: { passed: 1, total: 1, ratePct: 100 },
      },
      result: { flagsOk: true, recommendationOk: true, passed: true },
      exitCode: 0,
    });
    expect(report.fixtures).toHaveLength(1);
  });

  it('exits 1 when a deterministic check misses its threshold', () => {
    const report = buildReport(
      input({
        evaluations: [
          compareFixture(
            'f',
            expectation,
            outcome({ flags: [], recommendation: 'apply' }),
          ),
        ],
      }),
    );

    expect(report.exitCode).toBe(1);
    expect(report.result.passed).toBe(false);
  });

  it('is JSON-serializable and keeps verdicts under the indicative key only', () => {
    const report = buildReport(input());
    const parsed = JSON.parse(JSON.stringify(report)) as typeof report;

    expect(parsed.fixtures[0]!.indicative?.requirements).toHaveLength(2);
    expect(Object.keys(parsed.aggregate)).not.toContain('indicative');
  });
});

describe('formatReport', () => {
  it('states the configured chain, the models that answered and the candidate', () => {
    const text = formatReport(buildReport(input()));

    expect(text).toContain('model-a -> model-b');
    expect(text).toContain('Embedding model: embed-1');
    expect(text).toContain('model-a (2 calls), model-b (1 call)');
    expect(text).toContain('synthetic-alex');
    expect(text).toContain('Results depend on the model');
  });

  it('prints PASS lines for the recommendation and each flag', () => {
    const text = formatReport(buildReport(input()));

    expect(text).toContain('us-fixture');
    expect(text).toMatch(/recommendation\s+PASS\s+expected skip, got skip/);
    expect(text).toMatch(/flag us_only\s+PASS\s+expected blocker, got blocker/);
  });

  it('prints FAIL lines for missing, wrong-severity and unexpected flags and a wrong recommendation', () => {
    const text = formatReport(
      buildReport(
        input({
          evaluations: [
            compareFixture(
              'f',
              {
                recommendation: ['apply', 'apply_with_caveats'],
                flags: [
                  { code: 'us_only', severity: 'blocker' },
                  { code: 'work_authorization', severity: 'blocker' },
                ],
              },
              outcome({
                recommendation: 'skip',
                flags: [
                  { code: 'us_only', severity: 'info' },
                  { code: 'timezone_unparsed', severity: 'info' },
                ],
              }),
            ),
          ],
        }),
      ),
    );

    expect(text).toMatch(
      /recommendation\s+FAIL\s+expected apply or apply_with_caveats, got skip/,
    );
    expect(text).toMatch(/flag us_only\s+FAIL\s+expected blocker, got info/);
    expect(text).toMatch(
      /flag work_authorization\s+FAIL\s+expected blocker, not raised/,
    );
    expect(text).toMatch(
      /flag timezone_unparsed\s+FAIL\s+not expected, got info/,
    );
    expect(text).toContain('RESULT: FAIL (exit code 1)');
  });

  it('says that no flag was expected when none is', () => {
    const text = formatReport(
      buildReport(
        input({
          evaluations: [
            compareFixture(
              'f',
              { recommendation: 'skip', flags: [] },
              outcome({ flags: [] }),
            ),
          ],
        }),
      ),
    );

    expect(text).toMatch(/flags\s+PASS\s+none expected, none raised/);
  });

  it('prints verdicts as INDICATIVE, with the counts, and the aggregate rates and thresholds', () => {
    const text = formatReport(buildReport(input()));

    expect(text).toContain('verdicts (INDICATIVE)');
    expect(text).toContain('4/1/1');
    expect(text).toContain('Node.js (required): covered');
    expect(text).toMatch(
      /recommendation accuracy\s+1\/1 = 100\.0%\s+\(threshold >= 80%\)\s+PASS/,
    );
    expect(text).toMatch(
      /flags precision\s+100\.0%.*recall\s+100\.0%.*threshold >= 100%\)\s+PASS/,
    );
    expect(text).toContain('RESULT: PASS (exit code 0)');
  });

  it('prints n/a for rates without data', () => {
    const text = formatReport(
      buildReport(
        input({
          evaluations: [
            compareFixture('f', { flags: [] }, outcome({ flags: [] })),
          ],
        }),
      ),
    );

    expect(text).toMatch(/recommendation accuracy\s+n\/a/);
  });

  it('shows extraction mismatches as informational', () => {
    const text = formatReport(
      buildReport(
        input({
          evaluations: [
            compareFixture(
              'f',
              expectation,
              outcome({
                extractionMismatches: ['salary: expected a value, got null'],
              }),
            ),
          ],
        }),
      ),
    );

    expect(text).toMatch(/extraction \(informational\)\s+MISMATCH/);
    expect(text).toContain('salary: expected a value, got null');
  });

  it('shows an errored fixture with its message and no verdicts', () => {
    const text = formatReport(
      buildReport(
        input({
          evaluations: [
            failedFixture('broken', expectation, 'invalid_output: bad', []),
          ],
        }),
      ),
    );

    expect(text).toContain('broken');
    expect(text).toMatch(/ERROR\s+invalid_output: bad/);
    expect(text).not.toContain('verdicts (INDICATIVE)');
  });

  it('prints the same RESULT and aggregate whatever the verdicts are', () => {
    const covered = formatReport(
      buildReport(
        input({
          evaluations: [
            compareFixture(
              'f',
              expectation,
              outcome({
                counts: { covered: 6, partial: 0, missing: 0 },
                scorePct: 100,
              }),
            ),
          ],
        }),
      ),
    );
    const missing = formatReport(
      buildReport(
        input({
          evaluations: [
            compareFixture(
              'f',
              expectation,
              outcome({
                counts: { covered: 0, partial: 0, missing: 6 },
                scorePct: 0,
              }),
            ),
          ],
        }),
      ),
    );

    const tail = (text: string) => text.slice(text.indexOf('Aggregate'));
    expect(tail(covered)).toBe(tail(missing));
    expect(covered).toContain('RESULT: PASS');
    expect(missing).toContain('RESULT: PASS');
  });
});
