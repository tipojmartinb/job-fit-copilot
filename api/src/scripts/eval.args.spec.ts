import {
  DEFAULT_JSON_PATH,
  DEFAULT_MIN_FLAGS_PCT,
  DEFAULT_MIN_RECOMMENDATION_PCT,
  parseEvalArgs,
  USAGE,
} from './eval.args.js';

describe('parseEvalArgs', () => {
  it('defaults to every fixture, the documented thresholds and the git-ignored report path', () => {
    expect(parseEvalArgs([])).toEqual({
      ok: true,
      fixtures: [],
      jsonPath: DEFAULT_JSON_PATH,
      minFlagsPct: 100,
      minRecommendationPct: 80,
    });
    expect(DEFAULT_MIN_FLAGS_PCT).toBe(100);
    expect(DEFAULT_MIN_RECOMMENDATION_PCT).toBe(80);
    expect(DEFAULT_JSON_PATH.startsWith('data/')).toBe(true);
  });

  it('reads --fixture (repeatable), --json and both thresholds', () => {
    expect(
      parseEvalArgs([
        '--fixture',
        'us-only-node-fintech',
        '--fixture',
        'tz-cet-hours-platform',
        '--json',
        'out/report.json',
        '--min-flags',
        '90',
        '--min-recommendation',
        '62.5',
      ]),
    ).toEqual({
      ok: true,
      fixtures: ['us-only-node-fintech', 'tz-cet-hours-platform'],
      jsonPath: 'out/report.json',
      minFlagsPct: 90,
      minRecommendationPct: 62.5,
    });
  });

  it.each([
    ['an unknown option', ['--nope']],
    ['a positional argument', ['us-only-node-fintech']],
    ['--fixture without a value', ['--fixture']],
    ['--json without a value', ['--json']],
    ['a blank --json', ['--json', '  ']],
    ['a blank --fixture', ['--fixture', '']],
    ['--min-flags without a value', ['--min-flags']],
    ['a non-numeric --min-flags', ['--min-flags', 'high']],
    ['--min-flags above 100', ['--min-flags', '101']],
    ['a negative --min-recommendation', ['--min-recommendation=-1']],
    ['a non-numeric --min-recommendation', ['--min-recommendation', '80%']],
  ])('rejects %s with the usage text', (_name, argv) => {
    const result = parseEvalArgs(argv);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(USAGE);
  });

  it('accepts the threshold bounds 0 and 100', () => {
    expect(
      parseEvalArgs(['--min-flags', '0', '--min-recommendation', '100']),
    ).toMatchObject({ ok: true, minFlagsPct: 0, minRecommendationPct: 100 });
  });

  it('never echoes a rejected value', () => {
    const result = parseEvalArgs(['--min-flags', 'secret-looking-value']);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).not.toContain('secret-looking');
  });
});
