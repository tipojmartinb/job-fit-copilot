import {
  UTC_OFFSET_OPTIONS,
  addCountry,
  addTerm,
  buildCvRequest,
  checkCvText,
  checkLabel,
  formatUtcOffset,
  reviewKey,
  type ProfileFormValues,
} from './profile-form';

const CV = 'Synthetic CV line. '.repeat(15);

function values(overrides: Partial<ProfileFormValues> = {}): ProfileFormValues {
  return {
    label: 'synthetic-alex',
    text: CV,
    terms: [],
    country: '',
    authorized: [],
    utcOffset: '',
    ...overrides,
  };
}

describe('checkLabel', () => {
  it.each(['me', 'synthetic-alex', 'cv-2026', 'a1', 'x'])('accepts %s', (label) => {
    expect(checkLabel(label)).toEqual({ valid: true, message: '' });
  });

  it.each([
    ['', /required/i],
    ['   ', /required/i],
    ['Alex', /lowercase/i],
    ['my cv', /lowercase/i],
    ['-me', /start and end/i],
    ['me-', /start and end/i],
    ['mé', /lowercase/i],
    ['a'.repeat(81), /80/],
  ])('rejects %j with a helpful message', (label, message) => {
    const check = checkLabel(label);
    expect(check.valid).toBe(false);
    expect(check.message).toMatch(message);
  });

  it('trims like the API does', () => {
    expect(checkLabel('  me  ').valid).toBe(true);
  });
});

describe('checkCvText', () => {
  it('counts the trimmed length against the API limits (200–30000)', () => {
    expect(checkCvText('   ')).toMatchObject({ length: 0, valid: false, problem: 'empty' });
    expect(checkCvText('x'.repeat(199))).toMatchObject({ valid: false, problem: 'too_short' });
    expect(checkCvText(`  ${'x'.repeat(200)}  `)).toMatchObject({ length: 200, valid: true, problem: null });
    expect(checkCvText('x'.repeat(30000))).toMatchObject({ valid: true });
    const long = checkCvText('x'.repeat(30001));
    expect(long).toMatchObject({ valid: false, problem: 'too_long' });
    expect(long.message).toContain('1 character');
  });
});

describe('addTerm', () => {
  it('trims, appends and keeps order', () => {
    expect(addTerm(['Alex Example'], '  Main Street 12 ')).toEqual({
      terms: ['Alex Example', 'Main Street 12'],
      error: null,
    });
  });

  it('ignores an empty term without an error', () => {
    expect(addTerm(['a'], '   ')).toEqual({ terms: ['a'], error: null });
  });

  it('refuses a duplicate regardless of case and accents', () => {
    const result = addTerm(['José Pérez'], 'jose perez');
    expect(result.terms).toEqual(['José Pérez']);
    expect(result.error).toMatch(/already/i);
  });

  it('refuses more than 20 terms and terms over 200 characters', () => {
    const many = Array.from({ length: 20 }, (_, i) => `term ${i}`);
    expect(addTerm(many, 'one more').error).toMatch(/20/);
    expect(addTerm([], 'x'.repeat(201)).error).toMatch(/200/);
    expect(addTerm([], 'x'.repeat(200)).error).toBeNull();
  });
});

describe('addCountry', () => {
  it('uppercases two-letter codes and avoids duplicates', () => {
    expect(addCountry([], ' ar ')).toEqual({ countries: ['AR'], error: null });
    expect(addCountry(['AR'], 'ar')).toEqual({ countries: ['AR'], error: null });
  });

  it('rejects anything that is not two letters, naming the rule', () => {
    for (const bad of ['A', 'ARG', '1A', 'A-']) {
      const result = addCountry(['AR'], bad);
      expect(result.countries).toEqual(['AR']);
      expect(result.error).toMatch(/two letters/i);
    }
  });

  it('refuses more than 30 countries', () => {
    const list = Array.from({ length: 30 }, (_, i) =>
      `${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`,
    );
    expect(addCountry(list, 'ZZ').error).toMatch(/30/);
  });
});

describe('UTC offsets', () => {
  it('formats minutes as friendly labels', () => {
    expect(formatUtcOffset(-180)).toBe('UTC-3');
    expect(formatUtcOffset(0)).toBe('UTC±0');
    expect(formatUtcOffset(60)).toBe('UTC+1');
    expect(formatUtcOffset(330)).toBe('UTC+5:30');
    expect(formatUtcOffset(-570)).toBe('UTC-9:30');
    expect(formatUtcOffset(840)).toBe('UTC+14');
  });

  it('offers only offsets the API accepts (-720 to 840), sorted, including UTC-3', () => {
    const minutes = UTC_OFFSET_OPTIONS.map((option) => option.minutes);
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
    expect(Math.min(...minutes)).toBe(-720);
    expect(Math.max(...minutes)).toBe(840);
    expect(minutes).toContain(-180);
    expect(UTC_OFFSET_OPTIONS.find((o) => o.minutes === -180)?.label).toBe('UTC-3');
  });
});

describe('buildCvRequest', () => {
  it('sends trimmed label and text, the terms, and explicit attributes', () => {
    const request = buildCvRequest(
      values({
        label: ' synthetic-alex ',
        text: `  ${CV}  `,
        terms: ['Alex Example'],
        country: 'ar',
        authorized: ['AR', 'UY'],
        utcOffset: '-180',
      }),
    );

    expect(request).toEqual({
      label: 'synthetic-alex',
      text: CV.trim(),
      redactTerms: ['Alex Example'],
      profile: {
        countryCode: 'AR',
        authorizedCountries: ['AR', 'UY'],
        utcOffsetMinutes: -180,
      },
    });
  });

  it('clears attributes that the form leaves empty (null / [] / null)', () => {
    expect(buildCvRequest(values()).profile).toEqual({
      countryCode: null,
      authorizedCountries: [],
      utcOffsetMinutes: null,
    });
  });

  it('sends UTC+0 as 0, not as "not set"', () => {
    expect(buildCvRequest(values({ utcOffset: '0' })).profile?.utcOffsetMinutes).toBe(0);
  });
});

describe('reviewKey', () => {
  it('changes when the text or the terms change, not when other settings change', () => {
    const base = reviewKey(values({ terms: ['a'] }));
    expect(reviewKey(values({ terms: ['a'] }))).toBe(base);
    expect(reviewKey(values({ terms: ['a'], text: `${CV}x` }))).not.toBe(base);
    expect(reviewKey(values({ terms: ['a', 'b'] }))).not.toBe(base);
    expect(reviewKey(values({ terms: ['a'], label: 'other', country: 'AR' }))).toBe(base);
  });

  it('ignores surrounding whitespace in the text, like the API', () => {
    expect(reviewKey(values({ text: ` ${CV} ` }))).toBe(reviewKey(values({ text: CV })));
  });
});
