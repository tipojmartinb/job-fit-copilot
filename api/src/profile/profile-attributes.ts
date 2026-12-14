import { z } from 'zod';

/**
 * Candidate attributes the deterministic flags use (ADR-022). Every field is
 * optional in a request: a missing field is left unchanged, `null` (country,
 * offset) or `[]` (authorized countries) clears it.
 */
const countryCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'must be a two-letter ISO-3166 country code')
  .transform((code) => code.toUpperCase());

export const profileAttributesSchema = z.object({
  countryCode: countryCodeSchema.nullable().optional(),
  authorizedCountries: z
    .array(countryCodeSchema)
    .max(30)
    .transform((codes) => [...new Set(codes)])
    .optional(),
  /** UTC-12:00 to UTC+14:00, in minutes (UTC-3 is -180). */
  utcOffsetMinutes: z.number().int().min(-720).max(840).nullable().optional(),
});

export type ProfileAttributesInput = z.infer<typeof profileAttributesSchema>;

/** `PATCH /profile/:id` needs at least one attribute. */
export const updateProfileBodySchema = profileAttributesSchema.refine(
  (body) => Object.values(body).some((value) => value !== undefined),
  {
    message:
      'at least one of countryCode, authorizedCountries, utcOffsetMinutes is required',
  },
);

/** A candidate's attributes as stored; `authorizedCountries` is never null. */
export interface CandidateProfile {
  candidateId: string;
  countryCode: string | null;
  authorizedCountries: string[];
  utcOffsetMinutes: number | null;
}

/** Keeps only the attributes that were given (not `undefined`). */
export function definedAttributes(
  input: ProfileAttributesInput,
): ProfileAttributesInput {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as ProfileAttributesInput;
}
