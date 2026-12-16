import type {
  Candidate,
  CvPreview,
  EvidenceHit,
  Flag,
  IngestResult,
  JobSummary,
  MatchResult,
  MatchedRequirement,
  StoredEvidence,
  StoredJob,
} from '@/lib/schemas';

/** Test data builders. All data is synthetic. */

export const JOB_ID = '5b6f2c1e-6f0e-4a57-9a43-2f6d6a8d9c10';
export const CANDIDATE_ID = '11111111-1111-4111-8111-111111111111';
export const EVIDENCE_IDS = [
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
] as const;

export function makeEvidence(overrides: Partial<EvidenceHit> = {}): EvidenceHit {
  return {
    id: EVIDENCE_IDS[0],
    source: 'Experience — Northwind | Backend Engineer | 2021 – 2024',
    text: 'Built a RabbitMQ pipeline with dead-letter queues and retries.',
    distance: 0.337,
    ...overrides,
  };
}

export function makeRequirement(
  overrides: Partial<MatchedRequirement> = {},
): MatchedRequirement {
  return {
    index: 0,
    name: 'RabbitMQ',
    category: 'framework',
    importance: 'required',
    minYears: 3,
    verdict: 'covered',
    rationale: 'The CV shows a production RabbitMQ pipeline.',
    citedEvidenceIds: [EVIDENCE_IDS[0]],
    evidence: [
      makeEvidence({ id: EVIDENCE_IDS[0], distance: 0.337 }),
      makeEvidence({
        id: EVIDENCE_IDS[1],
        source: 'Skills',
        text: 'Messaging: RabbitMQ, Kafka.',
        distance: 0.363,
      }),
      makeEvidence({
        id: EVIDENCE_IDS[2],
        source: 'Summary',
        text: 'Backend engineer with ten years of experience.',
        distance: 0.398,
      }),
    ],
    ...overrides,
  };
}

export function makeFlag(overrides: Partial<Flag> = {}): Flag {
  return {
    code: 'us_only',
    severity: 'blocker',
    message: 'The posting is open to US residents only.',
    source: 'must be located in the United States',
    ...overrides,
  };
}

export function makeMatch(overrides: Partial<MatchResult> = {}): MatchResult {
  return {
    matchId: '22222222-2222-4222-8222-222222222222',
    jobId: JOB_ID,
    candidateId: CANDIDATE_ID,
    flags: [],
    requirements: [makeRequirement()],
    summary: {
      covered: 1,
      partial: 0,
      missing: 0,
      scorePct: 100,
      recommendation: 'apply',
    },
    meta: { model: 'gemini-test', elapsedMs: 4321, downgradedUngrounded: 0 },
    ...overrides,
  };
}

export function makeStoredJob(overrides: Partial<StoredJob> = {}): StoredJob {
  return {
    id: JOB_ID,
    model: 'gemini-test',
    createdAt: '2026-01-02T03:04:05.000Z',
    requirements: {
      title: 'Senior Backend Engineer',
      company: 'Company A',
      seniority: 'senior',
      minYearsExperience: 6,
      employmentType: 'contractor',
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
          name: 'RabbitMQ',
          importance: 'required',
          minYears: 3,
          quote: 'experience with RabbitMQ',
        },
      ],
    },
    ...overrides,
  };
}

export function makeCandidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: CANDIDATE_ID,
    label: 'synthetic-alex',
    evidenceCount: 20,
    createdAt: '2026-01-02T03:04:05.000Z',
    ...overrides,
  };
}

export function makeJobSummary(overrides: Partial<JobSummary> = {}): JobSummary {
  return {
    id: JOB_ID,
    title: 'Senior Backend Engineer',
    company: 'Company A',
    createdAt: '2026-01-02T03:04:05.000Z',
    ...overrides,
  };
}

export const EVIDENCE_ITEM_IDS = [
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
] as const;

export function makeStoredEvidence(
  overrides: Partial<StoredEvidence> = {},
): StoredEvidence {
  return {
    id: EVIDENCE_ITEM_IDS[0],
    source: 'Experience — Northwind | Backend Engineer | 2021 – 2024',
    text: 'Built a RabbitMQ pipeline with dead-letter queues and retries.',
    ...overrides,
  };
}

export function makeCvPreview(overrides: Partial<CvPreview> = {}): CvPreview {
  return {
    redactedText: 'SUMMARY\nBackend engineer. Contact: [EMAIL] [PHONE]\n[REDACTED] lives in [REDACTED].',
    redactions: { email: 1, phone: 1, url: 0, term: 2 },
    chunkCount: 4,
    ...overrides,
  };
}

export function makeIngestResult(
  overrides: Partial<IngestResult> = {},
): IngestResult {
  return {
    candidateId: CANDIDATE_ID,
    chunks: 4,
    redactions: { email: 1, phone: 1, url: 0, term: 2 },
    ...overrides,
  };
}
