import { join } from 'node:path';
import { loadEvalFixtures, type EvalFixture } from './eval-fixtures.js';

const jobs = join(import.meta.dirname, '../../test/fixtures/jobs');
const fixtures = loadEvalFixtures([jobs, join(jobs, 'eval')]);

const codes = (fixture: EvalFixture) =>
  fixture.expected.flags.map((f) => f.code);
const severities = (fixture: EvalFixture, code: string) =>
  fixture.expected.flags.find((f) => f.code === code)?.severity;

describe('committed eval fixtures', () => {
  it('load with their key facts and expected outcomes (at least five)', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(5);
    expect(fixtures.map((f) => f.name)).toEqual(
      expect.arrayContaining([
        'us-only-node-fintech',
        'us-employees-node-typescript',
        'backend-node-est-hours',
        'latam-fullstack-react-go',
        'latam-ai-agents-builder',
      ]),
    );
  });

  it('cover a US-only blocker, a work-authorization blocker alone, a time zone warning and a strong LATAM match', () => {
    const usOnly = fixtures.filter(
      (f) =>
        codes(f).includes('us_only') && severities(f, 'us_only') === 'blocker',
    );
    const authOnly = fixtures.filter(
      (f) =>
        severities(f, 'work_authorization') === 'blocker' &&
        !codes(f).includes('us_only'),
    );
    const timezone = fixtures.filter(
      (f) => severities(f, 'timezone_overlap') === 'warning',
    );
    const strongMatch = fixtures.filter(
      (f) =>
        f.expected.flags.length === 0 && f.expected.recommendation === 'apply',
    );

    expect(usOnly.length).toBeGreaterThanOrEqual(1);
    expect(authOnly.length).toBeGreaterThanOrEqual(1);
    expect(timezone.length).toBeGreaterThanOrEqual(1);
    expect(strongMatch.length).toBeGreaterThanOrEqual(1);
    for (const fixture of [...usOnly, ...authOnly]) {
      expect(fixture.expected.recommendation).toBe('skip');
    }
  });

  it.each(fixtures.map((f) => [f.name, f] as const))(
    '%s is a synthetic posting of 150-300 words with no contact data',
    (_name, fixture) => {
      const words = fixture.text.trim().split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(150);
      expect(words).toBeLessThanOrEqual(300);
      expect(fixture.text).not.toMatch(/@|https?:\/\/|\+\d{6,}/);
    },
  );
});
