import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validRequirements } from '../../test/support/valid-requirements.js';
import {
  compareExpectations,
  expectedSchema,
  type Expected,
} from './fixture-expectations.js';

const requirement = (
  name: string,
  importance: 'required' | 'preferred' = 'required',
) => ({
  category: 'other' as const,
  name,
  importance,
  minYears: null,
  quote: name,
});

describe('compareExpectations', () => {
  it('returns no mismatches when every expected fact holds', () => {
    const actual = validRequirements({
      workModel: 'remote',
      minYearsExperience: 6,
      requirements: [requirement('React'), requirement('Golang')],
    });
    const expected: Expected = {
      fields: {
        workModel: 'remote',
        minYearsExperience: 6,
        'location.usOnly': false,
      },
      requirements: [
        { name: ['React'], importance: 'required' },
        { name: ['Go', 'Golang'] },
      ],
      minRequirements: 2,
    };

    expect(compareExpectations(actual, expected)).toEqual([]);
  });

  it('reports a field mismatch with the expected and actual values', () => {
    const actual = validRequirements({ workModel: 'hybrid' });

    expect(
      compareExpectations(actual, { fields: { workModel: 'remote' } }),
    ).toEqual(['workModel: expected "remote", got "hybrid"']);
  });

  it('distinguishes null from false and supports nested paths', () => {
    const actual = validRequirements({
      location: { allowedRegions: [], usOnly: null, notes: null },
    });

    expect(
      compareExpectations(actual, { fields: { 'location.usOnly': false } }),
    ).toEqual(['location.usOnly: expected false, got null']);
  });

  it('accepts any value of an allowed list', () => {
    const actual = validRequirements();

    expect(
      compareExpectations(actual, {
        fields: { 'workAuthorization.required': [null, false] },
      }),
    ).toEqual([]);
    expect(
      compareExpectations(actual, {
        fields: { 'workAuthorization.required': [true, false] },
      }),
    ).toEqual([
      'workAuthorization.required: expected one of true, false, got null',
    ]);
  });

  it('supports "$notNull"', () => {
    expect(
      compareExpectations(validRequirements({ salary: null }), {
        fields: { salary: '$notNull' },
      }),
    ).toEqual(['salary: expected a value, got null']);
    expect(
      compareExpectations(validRequirements({ salary: '$100k' }), {
        fields: { salary: '$notNull' },
      }),
    ).toEqual([]);
  });

  it('matches requirement names as whole words, case-insensitively', () => {
    const actual = validRequirements({
      requirements: [requirement('Google Cloud'), requirement('node.js')],
    });

    expect(
      compareExpectations(actual, {
        requirements: [{ name: ['Go'] }, { name: ['Node'] }],
      }),
    ).toEqual(['requirement Go: not found']);
  });

  it('checks the importance of an expected requirement', () => {
    const actual = validRequirements({
      requirements: [requirement('Python', 'preferred')],
    });

    expect(
      compareExpectations(actual, {
        requirements: [{ name: ['Python'], importance: 'required' }],
      }),
    ).toEqual(['requirement Python: not found as required']);
    expect(
      compareExpectations(actual, {
        requirements: [{ name: ['Python'], importance: 'preferred' }],
      }),
    ).toEqual([]);
  });

  it('checks the minimum number of requirements', () => {
    expect(
      compareExpectations(validRequirements({ requirements: [] }), {
        minRequirements: 3,
      }),
    ).toEqual(['requirements: expected at least 3, got 0']);
  });
});

describe('committed job fixtures', () => {
  const dir = join(import.meta.dirname, '../../test/fixtures/jobs');
  const names = readdirSync(dir)
    .filter((file) => file.endsWith('.txt'))
    .map((file) => file.replace(/\.txt$/, ''));

  it('has the five synthetic postings', () => {
    expect(names.sort()).toEqual([
      'backend-node-est-hours',
      'latam-ai-agents-builder',
      'latam-fullstack-react-go',
      'us-employees-node-typescript',
      'us-only-node-fintech',
    ]);
  });

  it.each([
    'backend-node-est-hours',
    'latam-ai-agents-builder',
    'latam-fullstack-react-go',
    'us-employees-node-typescript',
    'us-only-node-fintech',
  ])('%s has 150-300 words and a valid expected file', (name) => {
    const text = readFileSync(join(dir, `${name}.txt`), 'utf8');
    const words = text.trim().split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(150);
    expect(words).toBeLessThanOrEqual(300);
    // Posting length limits of POST /jobs.
    expect(text.trim().length).toBeGreaterThanOrEqual(200);

    const raw: unknown = JSON.parse(
      readFileSync(join(dir, `${name}.expected.json`), 'utf8'),
    );
    expect(expectedSchema.safeParse(raw).success).toBe(true);
  });
});
