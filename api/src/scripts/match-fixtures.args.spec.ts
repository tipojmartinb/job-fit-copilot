import {
  DEFAULT_CANDIDATE,
  parseMatchFixturesArgs,
  USAGE,
} from './match-fixtures.args.js';

describe('parseMatchFixturesArgs', () => {
  it('defaults to every fixture, the synthetic candidate, cleanup and a compact table', () => {
    expect(parseMatchFixturesArgs([])).toEqual({
      ok: true,
      fixtures: [],
      candidate: DEFAULT_CANDIDATE,
      keep: false,
      details: false,
    });
  });

  it('reads fixture names, --candidate, --keep and --details', () => {
    expect(
      parseMatchFixturesArgs([
        'us-only-node-fintech',
        'latam-ai-agents-builder',
        '--candidate',
        'me',
        '--keep',
        '--details',
      ]),
    ).toEqual({
      ok: true,
      fixtures: ['us-only-node-fintech', 'latam-ai-agents-builder'],
      candidate: 'me',
      keep: true,
      details: true,
    });
  });

  it.each([
    ['an unknown option', ['--nope']],
    ['a blank candidate', ['--candidate', '  ']],
    ['a candidate over 80 chars', ['--candidate', 'x'.repeat(81)]],
  ])('rejects %s with the usage text', (_name, argv) => {
    const result = parseMatchFixturesArgs(argv);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(USAGE);
  });
});
