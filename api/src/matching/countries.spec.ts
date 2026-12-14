import { normalizeCountry } from './countries.js';

describe('normalizeCountry', () => {
  it.each([
    ['US', 'US'],
    ['us', 'US'],
    ['USA', 'US'],
    ['U.S.', 'US'],
    ['U.S.A.', 'US'],
    ['United States', 'US'],
    ['united states of america', 'US'],
    ['the United States', 'US'],
    ['  United   States ', 'US'],
    ['America', 'US'],
    ['Argentina', 'AR'],
    ['AR', 'AR'],
    ['ARG', 'AR'],
    ['México', 'MX'],
    ['Mexico', 'MX'],
    ['Brasil', 'BR'],
    ['Brazil', 'BR'],
    ['UK', 'GB'],
    ['United Kingdom', 'GB'],
    ['Canada', 'CA'],
    ['Spain', 'ES'],
    ['España', 'ES'],
    ['Colombia', 'CO'],
    ['Uruguay', 'UY'],
    ['Chile', 'CL'],
    // Any two-letter ISO-looking code is accepted as is.
    ['nz', 'NZ'],
  ])('maps %j to %s', (text, code) => {
    expect(normalizeCountry(text)).toBe(code);
  });

  it.each([
    [''],
    ['   '],
    ['Narnia'],
    ['Latin America'],
    ['1'],
    ['A'],
    ['U S'],
  ])('returns null for %j', (text) => {
    expect(normalizeCountry(text)).toBeNull();
  });

  it('does not throw on odd input', () => {
    expect(() => normalizeCountry('x'.repeat(100_000))).not.toThrow();
    expect(normalizeCountry('\u{1F680}')).toBeNull();
  });
});
