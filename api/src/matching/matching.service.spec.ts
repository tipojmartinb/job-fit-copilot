import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Repository } from 'typeorm';
import { fakeEmbedding } from '../../test/support/fake-embeddings.js';
import { validRequirements } from '../../test/support/valid-requirements.js';
import type {
  JobRequirement,
  JobRequirements,
} from '../jobs/job-requirements.schema.js';
import type { JobsService } from '../jobs/jobs.service.js';
import { LlmError } from '../llm/llm.error.js';
import type { LlmService } from '../llm/llm.service.js';
import type { CandidateProfile } from '../profile/profile-attributes.js';
import type { ProfileService } from '../profile/profile.service.js';
import type { Match } from './match.entity.js';
import { MatchingService } from './matching.service.js';

const JOB_ID = '22222222-2222-4222-8222-222222222222';
const CANDIDATE_ID = '11111111-1111-4111-8111-111111111111';
const MATCH_ID = '33333333-3333-4333-8333-333333333333';

const AR: CandidateProfile = {
  candidateId: CANDIDATE_ID,
  countryCode: 'AR',
  authorizedCountries: ['AR'],
  utcOffsetMinutes: -180,
};

const requirement = (
  n: number,
  overrides: Partial<JobRequirement> = {},
): JobRequirement => ({
  category: 'framework',
  name: `Tech${n}`,
  importance: 'required',
  minYears: null,
  quote: `we use Tech${n} every day`,
  ...overrides,
});

const jobWith = (
  requirements: JobRequirement[],
  overrides: Partial<JobRequirements> = {},
): JobRequirements => validRequirements({ requirements, ...overrides });

/** Evidence ids returned for requirement n: ev-n-0 (closest), ev-n-1, ev-n-2. */
const hitsFor = (n: number) =>
  [0, 1, 2].map((k) => ({
    id: `ev-${n}-${k}`,
    source: `Source ${n}.${k}`,
    text: `CV text ${n}.${k}`,
    distance: 0.2 + k * 0.05,
  }));

type Judgment = {
  requirementIndex: number;
  verdict: 'covered' | 'partial' | 'missing';
  rationale: string;
  citedEvidenceIds: string[];
};

function setup(
  options: {
    job?: JobRequirements;
    judge?: (count: number) => Judgment[];
  } = {},
) {
  const job = options.job ?? jobWith([requirement(0)]);
  const jobs = {
    findOne: vi.fn(async (id: string) => ({
      id,
      requirements: job,
      model: 'm',
      createdAt: new Date(),
    })),
  };
  // Requirement n is the n-th search, so its evidence ids are ev-n-*.
  const searchByVector = vi.fn(
    async (_candidate: string, _vector: readonly number[], _limit: number) =>
      hitsFor(searchByVector.mock.calls.length - 1),
  );
  const profile = {
    getProfile: vi.fn(async (): Promise<CandidateProfile> => AR),
    searchByVector,
  };
  const embed = vi.fn(async (texts: string[], _options?: unknown) =>
    texts.map((text) => fakeEmbedding(text)),
  );
  const generateJson = vi.fn(
    async (_prompt: string, _schema: unknown): Promise<unknown> => ({
      judgments: (
        options.judge ??
        ((count: number) =>
          Array.from({ length: count }, (_, i) => ({
            requirementIndex: i,
            verdict: 'covered' as const,
            rationale: `Evidence ${i} shows it.`,
            citedEvidenceIds: [`ev-${i}-0`],
          })))
      )(job.requirements.length),
    }),
  );
  const save = vi.fn(async (row: Partial<Match>) => ({
    ...row,
    id: MATCH_ID,
    createdAt: new Date('2026-01-02T03:04:05Z'),
  }));
  const findOne = vi.fn<() => Promise<Match | null>>();
  const repo = {
    create: (value: Partial<Match>) => value,
    save,
    findOne,
  } as unknown as Repository<Match>;
  const service = new MatchingService(
    { embed, generateJson } as unknown as LlmService,
    jobs as unknown as JobsService,
    profile as unknown as ProfileService,
    { get: () => 'test-model' } as unknown as ConfigService<never, true>,
    repo,
  );
  return { service, jobs, profile, embed, generateJson, save, findOne };
}

describe('MatchingService.match', () => {
  it.each([1, 3, 12])(
    'makes ONE embed call and ONE generateJson call for %i requirements',
    async (count) => {
      const { service, embed, generateJson, profile } = setup({
        job: jobWith(Array.from({ length: count }, (_, i) => requirement(i))),
      });

      await service.match(JOB_ID, CANDIDATE_ID);

      expect(embed).toHaveBeenCalledTimes(1);
      expect(embed.mock.calls[0]![0]).toHaveLength(count);
      expect(embed.mock.calls[0]![1]).toEqual({ taskType: 'RETRIEVAL_QUERY' });
      expect(generateJson).toHaveBeenCalledTimes(1);
      expect(profile.searchByVector).toHaveBeenCalledTimes(count);
    },
  );

  it('builds one query per requirement from name, category, years and quote, redacted', async () => {
    const { service, embed } = setup({
      job: jobWith([
        requirement(0, { minYears: 5, quote: 'five years of Tech0' }),
        requirement(1, {
          category: 'cloud',
          quote: 'mail jobs@example.com about Tech1',
        }),
      ]),
    });

    await service.match(JOB_ID, CANDIDATE_ID);

    expect(embed.mock.calls[0]![0]).toEqual([
      'Tech0 (framework) 5+ years\nfive years of Tech0',
      'Tech1 (cloud)\nmail [EMAIL] about Tech1',
    ]);
  });

  it('searches the top 3 evidence rows per requirement for the candidate with its own vector', async () => {
    const { service, embed, profile } = setup({
      job: jobWith([requirement(0), requirement(1)]),
    });

    await service.match(JOB_ID, CANDIDATE_ID);

    const vectors = await embed.mock.results[0]!.value;
    expect(profile.searchByVector.mock.calls).toEqual([
      [CANDIDATE_ID, vectors[0], 3],
      [CANDIDATE_ID, vectors[1], 3],
    ]);
  });

  it('judges with one prompt that carries every requirement and its evidence as delimited data', async () => {
    const { service, generateJson } = setup({
      job: jobWith([requirement(0), requirement(1)]),
    });

    await service.match(JOB_ID, CANDIDATE_ID);

    const [prompt, schema] = generateJson.mock.calls[0]! as [
      string,
      { safeParse: (v: unknown) => { success: boolean } },
    ];
    expect(prompt).toMatch(/<<<REQUIREMENTS_START_[0-9a-f]+>>>/);
    expect(prompt).toContain('we use Tech0 every day');
    expect(prompt).toContain('we use Tech1 every day');
    expect(prompt).toContain('CV text 1.2');
    expect(prompt).toContain('ev-0-0');
    // The schema demands exactly one judgment per requirement.
    expect(schema.safeParse({ judgments: [] }).success).toBe(false);
  });

  it('returns the documented result and stores everything but the matchId', async () => {
    const { service, save } = setup({
      job: jobWith(
        [
          requirement(0, { minYears: 3 }),
          requirement(1, { importance: 'preferred' }),
        ],
        { location: { allowedRegions: [], usOnly: true, notes: null } },
      ),
      judge: () => [
        {
          requirementIndex: 0,
          verdict: 'covered',
          rationale: 'Four years of it.',
          citedEvidenceIds: ['ev-0-0', 'ev-0-1'],
        },
        {
          requirementIndex: 1,
          verdict: 'missing',
          rationale: 'Nothing about it.',
          citedEvidenceIds: [],
        },
      ],
    });

    const result = await service.match(JOB_ID, CANDIDATE_ID);

    expect(Object.keys(result)).toEqual([
      'matchId',
      'jobId',
      'candidateId',
      'flags',
      'requirements',
      'summary',
      'meta',
    ]);
    expect(result.matchId).toBe(MATCH_ID);
    expect(result.jobId).toBe(JOB_ID);
    expect(result.candidateId).toBe(CANDIDATE_ID);
    expect(result.flags.map((f) => f.code)).toEqual(['us_only']);
    expect(result.requirements[0]).toEqual({
      index: 0,
      name: 'Tech0',
      category: 'framework',
      importance: 'required',
      minYears: 3,
      verdict: 'covered',
      rationale: 'Four years of it.',
      citedEvidenceIds: ['ev-0-0', 'ev-0-1'],
      evidence: hitsFor(0),
    });
    expect(result.requirements[1]).toMatchObject({
      index: 1,
      importance: 'preferred',
      verdict: 'missing',
      citedEvidenceIds: [],
    });
    // required covered (2) + preferred missing (0) over weight 3, plus a blocker.
    expect(result.summary).toEqual({
      covered: 1,
      partial: 0,
      missing: 1,
      scorePct: 66.7,
      recommendation: 'skip',
    });
    expect(result.meta).toEqual({
      model: 'test-model',
      elapsedMs: expect.any(Number),
      downgradedUngrounded: 0,
    });
    const [row] = save.mock.calls[0]! as [
      { jobId: string; candidateId: string; result: Record<string, unknown> },
    ];
    expect(row.jobId).toBe(JOB_ID);
    expect(row.candidateId).toBe(CANDIDATE_ID);
    const withoutId: Partial<typeof result> = { ...result };
    delete withoutId.matchId;
    expect(row.result).toEqual(withoutId);
    expect(row.result).not.toHaveProperty('matchId');
  });

  it('keeps the evidence in the order of the search (distance ascending)', async () => {
    const { service } = setup();

    const result = await service.match(JOB_ID, CANDIDATE_ID);

    const distances = result.requirements[0]!.evidence.map((e) => e.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it('drops hallucinated citations and downgrades ungrounded verdicts', async () => {
    const { service } = setup({
      job: jobWith([requirement(0), requirement(1), requirement(2)]),
      judge: () => [
        {
          requirementIndex: 0,
          verdict: 'covered',
          rationale: 'r0',
          citedEvidenceIds: ['made-up', 'ev-0-1'],
        },
        {
          requirementIndex: 1,
          verdict: 'covered',
          rationale: 'r1',
          citedEvidenceIds: ['made-up'],
        },
        {
          requirementIndex: 2,
          verdict: 'partial',
          rationale: 'r2',
          // Real id, but of ANOTHER requirement's evidence.
          citedEvidenceIds: ['ev-0-0'],
        },
      ],
    });

    const result = await service.match(JOB_ID, CANDIDATE_ID);

    expect(
      result.requirements.map((r) => [r.verdict, r.citedEvidenceIds]),
    ).toEqual([
      ['covered', ['ev-0-1']],
      ['missing', []],
      ['missing', []],
    ]);
    expect(result.meta.downgradedUngrounded).toBe(2);
    expect(result.summary).toMatchObject({
      covered: 1,
      partial: 0,
      missing: 2,
    });
  });

  it('recommends from the score and flags', async () => {
    const covered = (count: number): Judgment[] =>
      Array.from({ length: count }, (_, i) => ({
        requirementIndex: i,
        verdict: 'covered',
        rationale: 'ok',
        citedEvidenceIds: [`ev-${i}-0`],
      }));

    const clean = setup({ judge: covered });
    await expect(
      clean.service.match(JOB_ID, CANDIDATE_ID),
    ).resolves.toMatchObject({
      summary: { scorePct: 100, recommendation: 'apply' },
    });

    const warned = setup({
      job: jobWith([requirement(0)], { timezone: 'PST' }),
      judge: covered,
    });
    const result = await warned.service.match(JOB_ID, CANDIDATE_ID);
    expect(result.flags.map((f) => f.severity)).toEqual(['warning']);
    expect(result.summary.recommendation).toBe('apply');

    const blocked = setup({
      job: jobWith([requirement(0)], {
        location: { allowedRegions: [], usOnly: true, notes: null },
      }),
      judge: covered,
    });
    await expect(
      blocked.service.match(JOB_ID, CANDIDATE_ID),
    ).resolves.toMatchObject({
      summary: { scorePct: 100, recommendation: 'skip' },
    });
  });

  it('uses the candidate attributes for the flags', async () => {
    const { service, profile } = setup({
      job: jobWith([requirement(0)], {
        location: { allowedRegions: [], usOnly: true, notes: null },
      }),
    });
    profile.getProfile.mockResolvedValue({
      ...AR,
      countryCode: null,
      authorizedCountries: [],
    });

    const result = await service.match(JOB_ID, CANDIDATE_ID);

    expect(result.flags.map((f) => f.code)).toEqual([
      'candidate_profile_incomplete',
    ]);
  });

  it('skips the LLM entirely when the job has no requirements', async () => {
    const { service, embed, generateJson, save } = setup({
      job: jobWith([]),
    });

    const result = await service.match(JOB_ID, CANDIDATE_ID);

    expect(embed).not.toHaveBeenCalled();
    expect(generateJson).not.toHaveBeenCalled();
    expect(result.requirements).toEqual([]);
    expect(result.summary).toEqual({
      covered: 0,
      partial: 0,
      missing: 0,
      scorePct: null,
      recommendation: 'skip',
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for an unknown job or candidate before any LLM call or write', async () => {
    const unknownJob = setup();
    unknownJob.jobs.findOne.mockRejectedValue(new NotFoundException('job'));
    await expect(
      unknownJob.service.match(JOB_ID, CANDIDATE_ID),
    ).rejects.toBeInstanceOf(NotFoundException);

    const unknownCandidate = setup();
    unknownCandidate.profile.getProfile.mockRejectedValue(
      new NotFoundException('candidate'),
    );
    await expect(
      unknownCandidate.service.match(JOB_ID, CANDIDATE_ID),
    ).rejects.toBeInstanceOf(NotFoundException);

    for (const s of [unknownJob, unknownCandidate]) {
      expect(s.embed).not.toHaveBeenCalled();
      expect(s.generateJson).not.toHaveBeenCalled();
      expect(s.save).not.toHaveBeenCalled();
    }
  });

  it('stores nothing and propagates when the embedding fails', async () => {
    const { service, embed, generateJson, save } = setup();
    embed.mockRejectedValue(new LlmError('rate_limited', 'limited'));

    await expect(service.match(JOB_ID, CANDIDATE_ID)).rejects.toMatchObject({
      kind: 'rate_limited',
    });
    expect(generateJson).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('stores nothing and propagates invalid_output when the judgment is unusable', async () => {
    const { service, generateJson, save } = setup();
    generateJson.mockRejectedValue(
      new LlmError('invalid_output', 'unusable after repair'),
    );

    await expect(service.match(JOB_ID, CANDIDATE_ID)).rejects.toMatchObject({
      kind: 'invalid_output',
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('rejects embeddings of the wrong count or size with invalid_output', async () => {
    const wrongCount = setup({
      job: jobWith([requirement(0), requirement(1)]),
    });
    wrongCount.embed.mockResolvedValue([fakeEmbedding('x')]);
    await expect(
      wrongCount.service.match(JOB_ID, CANDIDATE_ID),
    ).rejects.toMatchObject({ kind: 'invalid_output' });

    const wrongSize = setup();
    wrongSize.embed.mockResolvedValue([[0.1, 0.2]]);
    await expect(
      wrongSize.service.match(JOB_ID, CANDIDATE_ID),
    ).rejects.toMatchObject({ kind: 'invalid_output' });

    expect(wrongCount.generateJson).not.toHaveBeenCalled();
    expect(wrongSize.generateJson).not.toHaveBeenCalled();
  });
});

describe('MatchingService.findLatest', () => {
  it('returns the latest stored result with its matchId and calls no LLM', async () => {
    const { service, findOne, embed, generateJson, save } = setup();
    const stored = {
      jobId: JOB_ID,
      candidateId: CANDIDATE_ID,
      flags: [],
      requirements: [],
      summary: {
        covered: 0,
        partial: 0,
        missing: 0,
        scorePct: null,
        recommendation: 'skip',
      },
      meta: { model: 'm', elapsedMs: 1, downgradedUngrounded: 0 },
    };
    findOne.mockResolvedValue({
      id: MATCH_ID,
      result: stored,
    } as unknown as Match);

    const result = await service.findLatest(JOB_ID, CANDIDATE_ID);

    expect(result).toEqual({ matchId: MATCH_ID, ...stored });
    expect(Object.keys(result)[0]).toBe('matchId');
    expect(findOne).toHaveBeenCalledWith({
      where: { jobId: JOB_ID, candidateId: CANDIDATE_ID },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    expect(embed).not.toHaveBeenCalled();
    expect(generateJson).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('throws 404 when there is no stored match', async () => {
    const { service, findOne } = setup();
    findOne.mockResolvedValue(null);

    await expect(
      service.findLatest(JOB_ID, CANDIDATE_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
