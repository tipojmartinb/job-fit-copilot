import { z } from 'zod';

/**
 * Single source of truth for what the extraction returns (ADR-016): the type,
 * the JSON Schema sent to Gemini and the validation of its answer all come
 * from this schema. `null` means "not stated in the posting"; the model must
 * never guess.
 */
export const REQUIREMENT_CATEGORIES = [
  'language',
  'framework',
  'database',
  'cloud',
  'practice',
  'domain',
  'soft',
  'other',
] as const;

const RequirementSchema = z.object({
  category: z.enum(REQUIREMENT_CATEGORIES),
  name: z.string().min(1),
  importance: z.enum(['required', 'preferred']),
  minYears: z.number().min(0).max(60).nullable(),
  /** Short verbatim excerpt of the posting that supports this requirement. */
  quote: z.string().min(1),
});

export const JobRequirementsSchema = z.object({
  title: z.string().min(1),
  company: z.string().nullable(),
  seniority: z.string().nullable(),
  minYearsExperience: z.number().min(0).max(60).nullable(),
  employmentType: z.enum(['employee', 'contractor', 'unknown']),
  workModel: z.enum(['remote', 'hybrid', 'onsite', 'unknown']),
  location: z.object({
    allowedRegions: z.array(z.string()),
    usOnly: z.boolean().nullable(),
    notes: z.string().nullable(),
  }),
  workAuthorization: z.object({
    required: z.boolean().nullable(),
    country: z.string().nullable(),
    sponsorshipOffered: z.boolean().nullable(),
  }),
  timezone: z.string().nullable(),
  englishLevel: z.string().nullable(),
  salary: z.string().nullable(),
  requirements: z.array(RequirementSchema).max(80),
});

export type JobRequirements = z.infer<typeof JobRequirementsSchema>;
export type JobRequirement = JobRequirements['requirements'][number];
