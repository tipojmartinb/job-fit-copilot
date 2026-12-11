import { z } from 'zod';
import type { JobRequirements } from './job-requirements.schema.js';

/**
 * Ground truth of a fixture posting (`<name>.expected.json`): only the key
 * facts that must hold, so the same files can drive the Day 6 evals.
 *
 * - `fields`: dotted path in the extraction -> expected value, a list of
 *   allowed values, or "$notNull".
 * - `requirements`: each entry matches a requirement whose name equals one of
 *   the alternatives as a whole word (case-insensitive), optionally with the
 *   given importance.
 */
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const expectedSchema = z.object({
  description: z.string().optional(),
  fields: z.record(z.string(), z.union([scalar, z.array(scalar)])).optional(),
  requirements: z
    .array(
      z.object({
        name: z.array(z.string()).min(1),
        importance: z.enum(['required', 'preferred']).optional(),
      }),
    )
    .optional(),
  minRequirements: z.number().int().min(0).optional(),
});

export type Expected = z.infer<typeof expectedSchema>;

const NOT_NULL = '$notNull';

function valueAt(source: unknown, path: string): unknown {
  let current = source;
  for (const key of path.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function nameMatches(actual: string, alternatives: string[]): boolean {
  return alternatives.some((alternative) =>
    new RegExp(
      `(?<![a-z0-9])${escapeRegExp(alternative)}(?![a-z0-9])`,
      'i',
    ).test(actual),
  );
}

/** Compares an extraction with the expected key facts; [] means a match. */
export function compareExpectations(
  actual: JobRequirements,
  expected: Expected,
): string[] {
  const mismatches: string[] = [];

  for (const [path, want] of Object.entries(expected.fields ?? {})) {
    const got = valueAt(actual, path);
    if (want === NOT_NULL) {
      if (got === null || got === undefined) {
        mismatches.push(
          `${path}: expected a value, got ${JSON.stringify(got ?? null)}`,
        );
      }
    } else if (Array.isArray(want)) {
      if (!want.includes(got as never)) {
        mismatches.push(
          `${path}: expected one of ${want.map((w) => JSON.stringify(w)).join(', ')}, got ${JSON.stringify(got ?? null)}`,
        );
      }
    } else if (got !== want) {
      mismatches.push(
        `${path}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got ?? null)}`,
      );
    }
  }

  for (const wanted of expected.requirements ?? []) {
    const label = wanted.name.join('/');
    const byName = actual.requirements.filter((r) =>
      nameMatches(r.name, wanted.name),
    );
    if (byName.length === 0) {
      mismatches.push(`requirement ${label}: not found`);
    } else if (
      wanted.importance !== undefined &&
      !byName.some((r) => r.importance === wanted.importance)
    ) {
      mismatches.push(
        `requirement ${label}: not found as ${wanted.importance}`,
      );
    }
  }

  if (
    expected.minRequirements !== undefined &&
    actual.requirements.length < expected.minRequirements
  ) {
    mismatches.push(
      `requirements: expected at least ${expected.minRequirements}, got ${actual.requirements.length}`,
    );
  }

  return mismatches;
}
