import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkCandidateProfile,
  EvalConfigError,
  EVAL_CANDIDATE_PROFILE,
  loadEvalFixtures,
} from './eval-fixtures.js';

const EXPECTED = { description: 'x', minRequirements: 1 };
const EVAL = { recommendation: 'skip', flags: [] };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'jfc-eval-fixtures-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(
  dir: string,
  name: string,
  parts: { text?: boolean; expected?: unknown; evalJson?: unknown } = {},
) {
  mkdirSync(dir, { recursive: true });
  const text = parts.text ?? true;
  // An explicit `undefined` means "do not write that file".
  const expected = 'expected' in parts ? parts.expected : EXPECTED;
  const evalJson = 'evalJson' in parts ? parts.evalJson : EVAL;
  if (text) writeFileSync(join(dir, `${name}.txt`), `posting ${name}`);
  if (expected !== undefined) {
    writeFileSync(
      join(dir, `${name}.expected.json`),
      typeof expected === 'string' ? expected : JSON.stringify(expected),
    );
  }
  if (evalJson !== undefined) {
    writeFileSync(
      join(dir, `${name}.eval.json`),
      typeof evalJson === 'string' ? evalJson : JSON.stringify(evalJson),
    );
  }
}

function failure(run: () => unknown): EvalConfigError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(EvalConfigError);
    return error as EvalConfigError;
  }
  throw new Error('expected loadEvalFixtures to throw');
}

describe('loadEvalFixtures', () => {
  it('loads text, extraction facts and eval expectations, sorted by name, from every directory', () => {
    write(root, 'b-fixture', {
      evalJson: { ...EVAL, recommendation: ['apply', 'skip'] },
    });
    write(root, 'a-fixture', {
      evalJson: {
        recommendation: 'apply',
        flags: [{ code: 'timezone_overlap', severity: ['info', 'warning'] }],
      },
    });
    write(join(root, 'extra'), 'c-fixture');

    const fixtures = loadEvalFixtures([root, join(root, 'extra')]);

    expect(fixtures.map((f) => f.name)).toEqual([
      'a-fixture',
      'b-fixture',
      'c-fixture',
    ]);
    expect(fixtures[0]).toEqual({
      name: 'a-fixture',
      text: 'posting a-fixture',
      extraction: EXPECTED,
      expected: {
        recommendation: 'apply',
        flags: [{ code: 'timezone_overlap', severity: ['info', 'warning'] }],
      },
    });
    expect(fixtures[1]!.expected.recommendation).toEqual(['apply', 'skip']);
  });

  it('filters by name and keeps only the requested fixtures', () => {
    write(root, 'one');
    write(root, 'two');

    expect(loadEvalFixtures([root], ['two']).map((f) => f.name)).toEqual([
      'two',
    ]);
  });

  it('rejects an unknown fixture name and lists the available ones', () => {
    write(root, 'one');

    const error = failure(() => loadEvalFixtures([root], ['nope']));

    expect(error.message).toBe('Unknown fixture: nope. Available: one');
  });

  it('rejects a directory without fixtures', () => {
    expect(failure(() => loadEvalFixtures([root])).message).toMatch(
      /No fixtures found/,
    );
  });

  it('reports a missing eval expectations file by name', () => {
    write(root, 'one', { evalJson: undefined });

    expect(failure(() => loadEvalFixtures([root])).message).toBe(
      'Fixture one: missing one.eval.json (expected outcomes for npm run eval)',
    );
  });

  it('reports a missing key-facts file by name', () => {
    write(root, 'one', { expected: undefined });

    expect(failure(() => loadEvalFixtures([root])).message).toBe(
      'Fixture one: missing one.expected.json',
    );
  });

  it('reports invalid JSON by file name', () => {
    write(root, 'one', { evalJson: '{ not json' });

    expect(failure(() => loadEvalFixtures([root])).message).toBe(
      'Fixture one: one.eval.json is not valid JSON',
    );
  });

  it.each([
    [
      'an unknown flag code',
      { recommendation: 'skip', flags: [{ code: 'nope' }] },
    ],
    ['an unknown recommendation', { recommendation: 'maybe', flags: [] }],
    ['an unknown severity', { flags: [{ code: 'us_only', severity: 'huge' }] }],
    ['a missing flags list', { recommendation: 'skip' }],
    ['an extra key', { flags: [], extra: true }],
    [
      'a repeated flag code',
      { flags: [{ code: 'us_only' }, { code: 'us_only' }] },
    ],
  ])('rejects %s in the eval file', (_name, evalJson) => {
    write(root, 'one', { evalJson });

    expect(failure(() => loadEvalFixtures([root])).message).toMatch(
      /^Fixture one: one\.eval\.json is invalid: /,
    );
  });

  it('rejects an invalid key-facts file', () => {
    write(root, 'one', { expected: { minRequirements: 'many' } });

    expect(failure(() => loadEvalFixtures([root])).message).toMatch(
      /^Fixture one: one\.expected\.json is invalid: /,
    );
  });

  it('rejects the same fixture name in two directories', () => {
    write(root, 'one');
    write(join(root, 'extra'), 'one');

    expect(
      failure(() => loadEvalFixtures([root, join(root, 'extra')])).message,
    ).toBe('Fixture one exists in more than one directory');
  });
});

describe('checkCandidateProfile', () => {
  it('accepts the profile the expectations assume (Argentina, authorized AR, UTC-3)', () => {
    expect(EVAL_CANDIDATE_PROFILE).toEqual({
      countryCode: 'AR',
      authorizedCountries: ['AR'],
      utcOffsetMinutes: -180,
    });
    expect(checkCandidateProfile({ ...EVAL_CANDIDATE_PROFILE })).toEqual([]);
  });

  it('reports every attribute that differs', () => {
    expect(
      checkCandidateProfile({
        countryCode: 'US',
        authorizedCountries: ['AR', 'US'],
        utcOffsetMinutes: null,
      }),
    ).toEqual([
      'countryCode: expected "AR", got "US"',
      'authorizedCountries: expected ["AR"], got ["AR","US"]',
      'utcOffsetMinutes: expected -180, got null',
    ]);
  });
});
