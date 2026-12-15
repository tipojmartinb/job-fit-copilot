import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { expectedSchema, type Expected } from '../jobs/fixture-expectations.js';

/** A fixture or its expectations cannot be used; the message says why. */
export class EvalConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvalConfigError';
  }
}

export const RECOMMENDATIONS = ['apply', 'apply_with_caveats', 'skip'] as const;
export const FLAG_CODES = [
  'us_only',
  'work_authorization',
  'timezone_overlap',
  'timezone_unparsed',
  'candidate_profile_incomplete',
] as const;
export const SEVERITIES = ['blocker', 'warning', 'info'] as const;

const oneOrMany = <T extends z.ZodType>(item: T) =>
  z.union([item, z.array(item).min(1)]);

/**
 * Expected pipeline outcome of a fixture for the synthetic candidate
 * (`<name>.eval.json`, next to the posting).
 *
 * - `recommendation`: the deterministic recommendation (a value, or the list of
 *   acceptable ones when the verdict split decides it); omitted means "not
 *   measured".
 * - `flags`: EVERY flag the match must raise, exhaustive: a flag that is not
 *   listed must not be raised. `severity` (a value or a list) is optional.
 */
export const evalExpectationSchema = z
  .object({
    description: z.string().optional(),
    recommendation: oneOrMany(z.enum(RECOMMENDATIONS)).optional(),
    flags: z
      .array(
        z.strictObject({
          code: z.enum(FLAG_CODES),
          severity: oneOrMany(z.enum(SEVERITIES)).optional(),
        }),
      )
      .refine(
        (flags) =>
          new Set(flags.map((flag) => flag.code)).size === flags.length,
        'a flag code is listed twice',
      ),
  })
  .strict();

export type EvalExpectation = z.infer<typeof evalExpectationSchema>;

export interface EvalFixture {
  name: string;
  text: string;
  /** Extraction key facts (`<name>.expected.json`, shared with extract:fixtures). */
  extraction: Expected;
  expected: EvalExpectation;
}

/** The synthetic candidate the expectations are written for. */
export const EVAL_CANDIDATE_LABEL = 'synthetic-alex';
export const EVAL_CANDIDATE_PROFILE = {
  countryCode: 'AR',
  authorizedCountries: ['AR'],
  utcOffsetMinutes: -180,
} as const;

/** Mismatches between a stored profile and the one the expectations assume. */
export function checkCandidateProfile(profile: {
  countryCode: string | null;
  authorizedCountries: readonly string[];
  utcOffsetMinutes: number | null;
}): string[] {
  const problems: string[] = [];
  const want = EVAL_CANDIDATE_PROFILE;
  if (profile.countryCode !== want.countryCode) {
    problems.push(
      `countryCode: expected ${JSON.stringify(want.countryCode)}, got ${JSON.stringify(profile.countryCode)}`,
    );
  }
  const authorized = [...profile.authorizedCountries].sort();
  if (JSON.stringify(authorized) !== JSON.stringify(want.authorizedCountries)) {
    problems.push(
      `authorizedCountries: expected ${JSON.stringify(want.authorizedCountries)}, got ${JSON.stringify(profile.authorizedCountries)}`,
    );
  }
  if (profile.utcOffsetMinutes !== want.utcOffsetMinutes) {
    problems.push(
      `utcOffsetMinutes: expected ${want.utcOffsetMinutes}, got ${JSON.stringify(profile.utcOffsetMinutes)}`,
    );
  }
  return problems;
}

function readJson<T>(
  dir: string,
  name: string,
  suffix: string,
  schema: z.ZodType<T>,
  missingHint = '',
): T {
  const file = `${name}${suffix}`;
  const path = join(dir, file);
  if (!existsSync(path)) {
    throw new EvalConfigError(`Fixture ${name}: missing ${file}${missingHint}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new EvalConfigError(`Fixture ${name}: ${file} is not valid JSON`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new EvalConfigError(
      `Fixture ${name}: ${file} is invalid: ${problems}`,
    );
  }
  return parsed.data;
}

/**
 * Loads the fixtures found in `dirs` (every `<name>.txt` with its
 * `<name>.expected.json` and `<name>.eval.json` next to it), sorted by name.
 * `only` limits the run to the named fixtures. Throws EvalConfigError, with a
 * message naming the fixture and the file, when something is missing or invalid.
 */
export function loadEvalFixtures(
  dirs: readonly string[],
  only: readonly string[] = [],
): EvalFixture[] {
  const located = new Map<string, string>();
  for (const dir of dirs) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.txt')) continue;
      const name = file.replace(/\.txt$/, '');
      if (located.has(name)) {
        throw new EvalConfigError(
          `Fixture ${name} exists in more than one directory`,
        );
      }
      located.set(name, dir);
    }
  }
  const available = [...located.keys()].sort();
  if (available.length === 0) {
    throw new EvalConfigError('No fixtures found (expected <name>.txt files)');
  }
  const unknown = only.filter((name) => !located.has(name));
  if (unknown.length > 0) {
    throw new EvalConfigError(
      `Unknown fixture: ${unknown.join(', ')}. Available: ${available.join(', ')}`,
    );
  }
  const names =
    only.length === 0 ? available : available.filter((n) => only.includes(n));
  return names.map((name) => {
    const dir = located.get(name)!;
    return {
      name,
      text: readFileSync(join(dir, `${name}.txt`), 'utf8'),
      extraction: readJson(dir, name, '.expected.json', expectedSchema),
      expected: readJson(
        dir,
        name,
        '.eval.json',
        evalExpectationSchema,
        ' (expected outcomes for npm run eval)',
      ),
    };
  });
}
