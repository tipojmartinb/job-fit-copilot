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
