import {
  aggregate,
  exitCodeFor,
  meetsThresholds,
  type Aggregate,
  type FixtureEvaluation,
  type ThresholdResult,
  type Thresholds,
} from './eval-score.js';

export interface ReportInput {
  /** ISO timestamp, passed in so the report stays pure. */
  generatedAt: string;
  candidate: {
    label: string;
    countryCode: string | null;
    authorizedCountries: string[];
    utcOffsetMinutes: number | null;
  };
  /** GEMINI_MODEL followed by GEMINI_FALLBACK_MODELS (names only). */
  configuredChain: string[];
  embeddingModel: string;
  /** Models that actually answered, with their number of calls. */
  answered: { model: string; calls: number }[];
  thresholds: Thresholds;
  evaluations: FixtureEvaluation[];
}

/** The machine-readable report (`--json`). */
export interface EvalReport {
  generatedAt: string;
  candidate: ReportInput['candidate'];
  models: {
    configuredChain: string[];
    embeddingModel: string;
    answered: { model: string; calls: number }[];
  };
  thresholds: Thresholds;
  fixtures: FixtureEvaluation[];
  aggregate: Aggregate;
  result: ThresholdResult;
  exitCode: 0 | 1;
}

export function buildReport(input: ReportInput): EvalReport {
  const summary = aggregate(input.evaluations);
  return {
    generatedAt: input.generatedAt,
    candidate: input.candidate,
    models: {
      configuredChain: input.configuredChain,
      embeddingModel: input.embeddingModel,
      answered: input.answered,
    },
    thresholds: input.thresholds,
    fixtures: input.evaluations,
    aggregate: summary,
    result: meetsThresholds(summary, input.thresholds),
    exitCode: exitCodeFor(summary, input.thresholds),
  };
}

const LABEL_WIDTH = 28;
const row = (label: string, status: string, detail: string) =>
  `  ${label.padEnd(LABEL_WIDTH)} ${status.padEnd(4)}  ${detail}`;

const fmt = (value: number | null) =>
  value === null ? 'n/a' : `${value.toFixed(1)}%`;

const either = (values: readonly string[]) => values.join(' or ');

function formatOffset(minutes: number | null): string {
  if (minutes === null) return '-';
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hours = String(Math.floor(abs / 60));
  const rest = abs % 60;
  return `UTC${sign}${hours}${rest === 0 ? '' : `:${String(rest).padStart(2, '0')}`}`;
}

function formatFixture(fixture: FixtureEvaluation): string[] {
  const lines = [
    '',
    `${fixture.name}  [models: ${fixture.models.length === 0 ? '-' : fixture.models.join(', ')}]`,
  ];
  if (fixture.status === 'error') {
    lines.push(row('run', 'ERROR', fixture.message ?? 'failed'));
  }

  const { recommendation } = fixture;
  if (recommendation.pass !== null) {
    lines.push(
      row(
        'recommendation',
        recommendation.pass ? 'PASS' : 'FAIL',
        `expected ${either(recommendation.expected ?? [])}, got ${recommendation.actual ?? 'nothing'}`,
      ),
    );
  }

  const { flags } = fixture;
  if (flags.checks.length === 0 && flags.unexpected.length === 0) {
    lines.push(row('flags', 'PASS', 'none expected, none raised'));
  }
  for (const check of flags.checks) {
    const expectedSeverity =
      check.expectedSeverity === null
        ? 'raised'
        : either(check.expectedSeverity);
    lines.push(
      row(
        `flag ${check.code}`,
        check.status === 'pass' ? 'PASS' : 'FAIL',
        check.actualSeverity === null
          ? `expected ${expectedSeverity}, not raised`
          : `expected ${expectedSeverity}, got ${check.actualSeverity}`,
      ),
    );
  }
  for (const flag of flags.unexpected) {
    lines.push(
      row(`flag ${flag.code}`, 'FAIL', `not expected, got ${flag.severity}`),
    );
  }

  if (fixture.extraction.pass !== null) {
    lines.push(
      row(
        'extraction (informational)',
        '',
        fixture.extraction.pass ? 'OK' : 'MISMATCH',
      ),
    );
    for (const mismatch of fixture.extraction.mismatches) {
      lines.push(`      - ${mismatch}`);
    }
  }

  if (fixture.indicative !== null) {
    const v = fixture.indicative;
    lines.push(
      row(
        'verdicts (INDICATIVE)',
        '',
        `${v.covered}/${v.partial}/${v.missing} covered/partial/missing, score ${v.scorePct === null ? 'n/a' : v.scorePct}`,
      ),
    );
    for (const requirement of v.requirements) {
      lines.push(
        `      - ${requirement.name} (${requirement.importance}): ${requirement.verdict}`,
      );
    }
  }
  return lines;
}

/** The human-readable report printed by `npm run eval`. */
export function formatReport(report: EvalReport): string {
  const { candidate, models, thresholds, aggregate: summary } = report;
  const lines = [
    `Job Fit Copilot eval report (${report.generatedAt})`,
    `Candidate: ${candidate.label} (country ${candidate.countryCode ?? '-'}, authorized [${candidate.authorizedCountries.join(',')}], ${formatOffset(candidate.utcOffsetMinutes)})`,
    `Configured model chain: ${models.configuredChain.join(' -> ')} (GEMINI_MODEL, then GEMINI_FALLBACK_MODELS)`,
    `Embedding model: ${models.embeddingModel}`,
    `Models that answered: ${
      models.answered.length === 0
        ? 'none'
        : models.answered
            .map(
              (m) =>
                `${m.model} (${m.calls} ${m.calls === 1 ? 'call' : 'calls'})`,
            )
            .join(', ')
    }`,
  ];
  for (const fixture of report.fixtures) lines.push(...formatFixture(fixture));

  const { recommendation, flags, extraction } = summary;
  lines.push(
    '',
    'Aggregate (deterministic checks)',
    `  ${'recommendation accuracy'.padEnd(26)} ${
      recommendation.total === 0
        ? 'n/a'
        : `${recommendation.passed}/${recommendation.total} = ${fmt(recommendation.ratePct)}`
    }  (threshold >= ${thresholds.minRecommendationPct}%)  ${report.result.recommendationOk ? 'PASS' : 'FAIL'}`,
    `  ${'flags precision'.padEnd(26)} ${fmt(flags.precisionPct)}  recall ${fmt(flags.recallPct)}  (TP ${flags.truePositives}, FP ${flags.falsePositives}, FN ${flags.falseNegatives}; threshold >= ${thresholds.minFlagsPct}%)  ${report.result.flagsOk ? 'PASS' : 'FAIL'}`,
    `  ${'flags exact per fixture'.padEnd(26)} ${flags.fixturesPassed}/${flags.fixturesTotal}`,
    `  ${'extraction (informational)'.padEnd(26)} ${
      extraction.total === 0
        ? 'n/a'
        : `${extraction.passed}/${extraction.total} = ${fmt(extraction.ratePct)}`
    }  (not part of the exit code)`,
  );
  if (summary.errored > 0) {
    lines.push(
      `  ${summary.errored} fixture(s) failed to run and count as failed.`,
    );
  }
  lines.push(
    '',
    `RESULT: ${report.result.passed ? 'PASS' : 'FAIL'} (exit code ${report.exitCode})`,
    'Verdicts (covered/partial/missing) are INDICATIVE: they vary by model and never change the exit code. Results depend on the model(s) listed above.',
  );
  return lines.join('\n');
}
