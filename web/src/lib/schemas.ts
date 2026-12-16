import { z } from 'zod';

/**
 * Zod schemas for every API response the UI reads. They mirror the API
 * (`api/src/**`): the client validates what comes back instead of trusting it.
 * Dates travel as ISO strings (JSON), so they stay strings here.
 */

export const candidateSchema = z.object({
  id: z.string(),
  label: z.string(),
  evidenceCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export const candidateListSchema = z.object({
  candidates: z.array(candidateSchema),
});


const requirementSchema = z.object({
  category: z.string(),
  name: z.string(),
  importance: z.enum(['required', 'preferred']),
  minYears: z.number().nullable(),
  quote: z.string(),
});

export const jobRequirementsSchema = z.object({
  title: z.string(),
  company: z.string().nullable(),
  seniority: z.string().nullable(),
  minYearsExperience: z.number().nullable(),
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
  requirements: z.array(requirementSchema),
});

/** `POST /jobs` */
export const createdJobSchema = z.object({
  id: z.string(),
  requirements: jobRequirementsSchema,
  meta: z.object({
    model: z.string(),
    droppedUngrounded: z.number(),
    elapsedMs: z.number(),
  }),
});

/** `GET /jobs/:id` */
export const storedJobSchema = z.object({
  id: z.string(),
  requirements: jobRequirementsSchema,
  model: z.string(),
  createdAt: z.string(),
});

export const verdictSchema = z.enum(['covered', 'partial', 'missing']);
export const severitySchema = z.enum(['blocker', 'warning', 'info']);
export const recommendationSchema = z.enum([
  'apply',
  'apply_with_caveats',
  'skip',
]);

export const jobSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  company: z.string().nullable(),
  createdAt: z.string(),
  /**
   * Only present when the list was requested for a candidate: that
   * candidate's latest stored match, or null when it was not analyzed yet.
   */
  match: z
    .object({
      recommendation: recommendationSchema,
      score: z.number().nullable(),
    })
    .nullable()
    .optional(),
});
export const jobListSchema = z.object({ jobs: z.array(jobSummarySchema) });

export const flagSchema = z.object({
  // A string, not an enum: a new flag code on the API must not break the UI.
  code: z.string(),
  severity: severitySchema,
  message: z.string(),
  source: z.string(),
});

export const evidenceHitSchema = z.object({
  id: z.string(),
  source: z.string(),
  text: z.string(),
  distance: z.number(),
});

export const matchedRequirementSchema = z.object({
  index: z.number().int(),
  name: z.string(),
  category: z.string(),
  importance: z.enum(['required', 'preferred']),
  minYears: z.number().nullable(),
  verdict: verdictSchema,
  rationale: z.string(),
  citedEvidenceIds: z.array(z.string()),
  evidence: z.array(evidenceHitSchema),
});

/** `POST /jobs/:jobId/match` and `GET /jobs/:jobId/match?candidateId=` */
export const matchResultSchema = z.object({
  matchId: z.string(),
  jobId: z.string(),
  candidateId: z.string(),
  flags: z.array(flagSchema),
  requirements: z.array(matchedRequirementSchema),
  summary: z.object({
    covered: z.number(),
    partial: z.number(),
    missing: z.number(),
    scorePct: z.number().nullable(),
    recommendation: recommendationSchema,
  }),
  meta: z.object({
    model: z.string(),
    elapsedMs: z.number(),
    downgradedUngrounded: z.number(),
  }),
});

/** How many values of each type the API redacted; never the values. */
export const redactionCountsSchema = z.object({
  email: z.number().int().nonnegative(),
  phone: z.number().int().nonnegative(),
  url: z.number().int().nonnegative(),
  term: z.number().int().nonnegative(),
});

/** `POST /profile/cv/preview`: what would be stored, without storing it. */
export const cvPreviewSchema = z.object({
  redactedText: z.string(),
  redactions: redactionCountsSchema,
  chunkCount: z.number().int().nonnegative(),
});

/** `POST /profile/cv` */
export const ingestResultSchema = z.object({
  candidateId: z.string(),
  chunks: z.number().int().nonnegative(),
  redactions: redactionCountsSchema,
});

export const storedEvidenceSchema = z.object({
  id: z.string(),
  source: z.string(),
  text: z.string(),
});

/** `GET /profile/:candidateId/evidence` */
export const evidenceListSchema = z.object({
  count: z.number().int().nonnegative(),
  evidence: z.array(storedEvidenceSchema),
});

export type Candidate = z.infer<typeof candidateSchema>;
export type JobSummary = z.infer<typeof jobSummarySchema>;
export type JobRequirements = z.infer<typeof jobRequirementsSchema>;
export type CreatedJob = z.infer<typeof createdJobSchema>;
export type StoredJob = z.infer<typeof storedJobSchema>;
export type Verdict = z.infer<typeof verdictSchema>;
export type Severity = z.infer<typeof severitySchema>;
export type Recommendation = z.infer<typeof recommendationSchema>;
export type Flag = z.infer<typeof flagSchema>;
export type EvidenceHit = z.infer<typeof evidenceHitSchema>;
export type MatchedRequirement = z.infer<typeof matchedRequirementSchema>;
export type MatchResult = z.infer<typeof matchResultSchema>;
export type RedactionCounts = z.infer<typeof redactionCountsSchema>;
export type CvPreview = z.infer<typeof cvPreviewSchema>;
export type IngestResult = z.infer<typeof ingestResultSchema>;
export type StoredEvidence = z.infer<typeof storedEvidenceSchema>;
export type EvidenceList = z.infer<typeof evidenceListSchema>;
