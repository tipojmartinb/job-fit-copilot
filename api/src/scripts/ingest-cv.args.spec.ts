import { parseIngestArgs, USAGE } from './ingest-cv.args.js';

describe('parseIngestArgs', () => {
  it('reads the file, the label and every --redact term', () => {
    expect(
      parseIngestArgs([
        'data/cv.txt',
        '--label',
        'me',
        '--redact',
        'Ann Doe',
        '--redact',
        'Calle Falsa 123',
      ]),
    ).toEqual({
      ok: true,
      file: 'data/cv.txt',
      label: 'me',
      redactTerms: ['Ann Doe', 'Calle Falsa 123'],
    });
  });

  it('accepts options before the file and no --redact', () => {
    expect(parseIngestArgs(['--label', 'me', 'cv.txt'])).toEqual({
      ok: true,
      file: 'cv.txt',
      label: 'me',
      redactTerms: [],
    });
  });

  it.each([
    ['no arguments', []],
    ['no file', ['--label', 'me']],
    ['no label', ['cv.txt']],
    ['an empty label', ['cv.txt', '--label', '  ']],
    ['two files', ['a.txt', 'b.txt', '--label', 'me']],
    ['an unknown option', ['cv.txt', '--label', 'me', '--nope']],
    ['a label over 80 chars', ['cv.txt', '--label', 'x'.repeat(81)]],
    [
      'more than 20 terms',
      [
        'cv.txt',
        '--label',
        'me',
        ...Array.from({ length: 21 }, (_, i) => ['--redact', `t${i}`]).flat(),
      ],
    ],
    ['a blank term', ['cv.txt', '--label', 'me', '--redact', '  ']],
    [
      'a term over 200 chars',
      ['cv.txt', '--label', 'me', '--redact', 'x'.repeat(201)],
    ],
  ])(
    'rejects %s with the usage text and never echoes the arguments',
    (_label, argv) => {
      const result = parseIngestArgs(argv);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain(USAGE);
        expect(result.message).not.toContain('xxxxxxxx');
      }
    },
  );
});

describe('parseIngestArgs candidate attributes', () => {
  const base = ['cv.txt', '--label', 'me'];

  it('reads --country, every --authorized and --utc-offset-minutes (negative values included)', () => {
    expect(
      parseIngestArgs([
        ...base,
        '--country',
        'ar',
        '--authorized',
        'ar',
        '--authorized',
        'us',
        '--utc-offset-minutes',
        '-180',
      ]),
    ).toEqual({
      ok: true,
      file: 'cv.txt',
      label: 'me',
      redactTerms: [],
      profile: {
        countryCode: 'AR',
        authorizedCountries: ['AR', 'US'],
        utcOffsetMinutes: -180,
      },
    });
  });

  it('accepts the --option=value form and partial attributes', () => {
    expect(
      parseIngestArgs([...base, '--utc-offset-minutes=-180']),
    ).toMatchObject({ ok: true, profile: { utcOffsetMinutes: -180 } });
    expect(parseIngestArgs([...base, '--country', 'AR'])).toMatchObject({
      ok: true,
      profile: { countryCode: 'AR' },
    });
  });

  it('has no profile when no attribute option is given', () => {
    const result = parseIngestArgs(base);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && 'profile' in result).toBe(false);
  });

  it.each([
    ['a 3-letter country', ['--country', 'ARG']],
    ['a numeric country', ['--country', '12']],
    ['an invalid authorized code', ['--authorized', 'X']],
    ['a non-numeric offset', ['--utc-offset-minutes', 'abc']],
    ['a fractional offset', ['--utc-offset-minutes', '1.5']],
    ['an offset above UTC+14', ['--utc-offset-minutes', '900']],
    ['an offset below UTC-12', ['--utc-offset-minutes', '-900']],
    ['a blank offset', ['--utc-offset-minutes', ' ']],
  ])('rejects %s with the usage text', (_label, extra) => {
    const result = parseIngestArgs([...base, ...extra]);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(USAGE);
  });

  it('mentions the attribute options in the usage text', () => {
    expect(USAGE).toContain('--country');
    expect(USAGE).toContain('--authorized');
    expect(USAGE).toContain('--utc-offset-minutes');
  });
});
