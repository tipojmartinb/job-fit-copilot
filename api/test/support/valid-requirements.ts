import type { JobRequirements } from '../../src/jobs/job-requirements.schema.js';

/** A schema-valid extraction result for tests. */
export function validRequirements(
  overrides: Partial<JobRequirements> = {},
): JobRequirements {
  return {
    title: 'Senior Backend Engineer',
    company: null,
    seniority: 'senior',
    minYearsExperience: 6,
    employmentType: 'unknown',
    workModel: 'remote',
    location: { allowedRegions: ['LATAM'], usOnly: false, notes: null },
    workAuthorization: {
      required: null,
      country: null,
      sponsorshipOffered: null,
    },
    timezone: null,
    englishLevel: null,
    salary: null,
    requirements: [
      {
        category: 'framework',
        name: 'NestJS',
        importance: 'required',
        minYears: null,
        quote: 'experience with NestJS',
      },
    ],
    ...overrides,
  };
}
