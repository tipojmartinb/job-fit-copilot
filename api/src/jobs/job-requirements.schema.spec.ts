import { validRequirements } from '../../test/support/valid-requirements.js';
import { JobRequirementsSchema } from './job-requirements.schema.js';

describe('JobRequirementsSchema', () => {
  it('accepts a complete object, including nulls for "not stated"', () => {
    const value = validRequirements();

    expect(JobRequirementsSchema.parse(value)).toEqual(value);
  });

  it('accepts an empty requirements list', () => {
    expect(
      JobRequirementsSchema.safeParse(validRequirements({ requirements: [] }))
        .success,
    ).toBe(true);
  });

  it.each([
    ['title', { title: '' }],
    ['employmentType', { employmentType: 'freelance' }],
    ['workModel', { workModel: 'anywhere' }],
    ['minYearsExperience', { minYearsExperience: -1 }],
    ['minYearsExperience', { minYearsExperience: '6' }],
    ['location', { location: { allowedRegions: 'LATAM', usOnly: false } }],
  ])('rejects an invalid %s', (_field, override) => {
    const result = JobRequirementsSchema.safeParse({
      ...validRequirements(),
      ...override,
    });

    expect(result.success).toBe(false);
  });

  it.each(['title', 'location', 'workAuthorization', 'requirements'])(
    'requires the key %s',
    (key) => {
      const value: Record<string, unknown> = { ...validRequirements() };
      delete value[key];

      expect(JobRequirementsSchema.safeParse(value).success).toBe(false);
    },
  );

  it('rejects a requirement with an unknown category or importance, or without a quote', () => {
    const base = validRequirements().requirements[0]!;
    for (const bad of [
      { ...base, category: 'hobby' },
      { ...base, importance: 'nice' },
      { ...base, quote: '' },
      { ...base, quote: undefined },
    ]) {
      expect(
        JobRequirementsSchema.safeParse(
          validRequirements({ requirements: [bad as never] }),
        ).success,
      ).toBe(false);
    }
  });
});
