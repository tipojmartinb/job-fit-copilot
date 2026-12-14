import {
  POSTING_MAX_CHARS,
  POSTING_MIN_CHARS,
  checkPosting,
} from './validation';

describe('checkPosting', () => {
  it('exposes the API limits', () => {
    expect(POSTING_MIN_CHARS).toBe(200);
    expect(POSTING_MAX_CHARS).toBe(20000);
  });

  it('reports an empty posting', () => {
    expect(checkPosting('')).toEqual({
      length: 0,
      valid: false,
      problem: 'empty',
      message: 'Paste the job posting to analyze.',
    });
  });

  it('treats whitespace-only text as empty, like the API trims it', () => {
    expect(checkPosting(' \n\t  ').problem).toBe('empty');
    expect(checkPosting(' \n\t  ').length).toBe(0);
  });

  it('counts trimmed characters and rejects fewer than 200', () => {
    const result = checkPosting(`  ${'a'.repeat(150)}  `);

    expect(result).toEqual({
      length: 150,
      valid: false,
      problem: 'too_short',
      message: 'Too short: add 50 more characters (minimum 200).',
    });
  });

  it('accepts exactly 200 and exactly 20000 characters', () => {
    expect(checkPosting('a'.repeat(200))).toMatchObject({
      length: 200,
      valid: true,
      problem: null,
      message: '',
    });
    expect(checkPosting('a'.repeat(20000))).toMatchObject({
      length: 20000,
      valid: true,
      problem: null,
    });
  });

  it('rejects more than 20000 characters and says by how many', () => {
    const result = checkPosting('a'.repeat(20003));

    expect(result.valid).toBe(false);
    expect(result.problem).toBe('too_long');
    expect(result.message).toBe('Too long: remove 3 characters (maximum 20000).');
  });

  it('uses singular wording for one missing or extra character', () => {
    expect(checkPosting('a'.repeat(199)).message).toBe(
      'Too short: add 1 more character (minimum 200).',
    );
    expect(checkPosting('a'.repeat(20001)).message).toBe(
      'Too long: remove 1 character (maximum 20000).',
    );
  });
});
