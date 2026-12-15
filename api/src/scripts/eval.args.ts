import { parseArgs } from 'node:util';

/** Where the machine-readable report goes by default: `api/data/` is git-ignored. */
export const DEFAULT_JSON_PATH = 'data/eval-report.json';
/** Every flag the fixtures expect must be raised and nothing else. */
export const DEFAULT_MIN_FLAGS_PCT = 100;
/** Share of fixtures whose recommendation must be an expected one. */
export const DEFAULT_MIN_RECOMMENDATION_PCT = 80;

export const USAGE =
  'Usage: npm run eval -- [--fixture <name> ...] [--json <path>] [--min-flags <0-100>] [--min-recommendation <0-100>]';

export type EvalArgs =
  | {
      ok: true;
      /** Fixture names to run; empty means every fixture. */
      fixtures: string[];
      jsonPath: string;
      minFlagsPct: number;
      minRecommendationPct: number;
    }
  | { ok: false; message: string };

const fail = (reason: string): EvalArgs => ({
  ok: false,
  message: `${reason}\n${USAGE}`,
});

function percentage(
  value: string | undefined,
  fallback: number,
): number | null {
  if (value === undefined) return fallback;
  if (!/^\d+(\.\d+)?$/.test(value.trim())) return null;
  const number = Number(value);
  return number >= 0 && number <= 100 ? number : null;
}

/**
 * Parses the CLI arguments of `npm run eval`. Error messages name the
 * problem, never the rejected value.
 */
export function parseEvalArgs(argv: string[]): EvalArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      options: {
        fixture: { type: 'string', multiple: true },
        json: { type: 'string' },
        'min-flags': { type: 'string' },
        'min-recommendation': { type: 'string' },
      },
    });
  } catch {
    return fail('Invalid arguments.');
  }
  const { values } = parsed;

  const fixtures = (values.fixture ?? []).map((name) => name.trim());
  if (fixtures.some((name) => name === '')) {
    return fail('--fixture needs a fixture name.');
  }
  const jsonPath = values.json?.trim() ?? DEFAULT_JSON_PATH;
  if (jsonPath === '') return fail('--json needs a file path.');

  const minFlagsPct = percentage(values['min-flags'], DEFAULT_MIN_FLAGS_PCT);
  if (minFlagsPct === null) {
    return fail('--min-flags must be a number from 0 to 100.');
  }
  const minRecommendationPct = percentage(
    values['min-recommendation'],
    DEFAULT_MIN_RECOMMENDATION_PCT,
  );
  if (minRecommendationPct === null) {
    return fail('--min-recommendation must be a number from 0 to 100.');
  }
  return { ok: true, fixtures, jsonPath, minFlagsPct, minRecommendationPct };
}
