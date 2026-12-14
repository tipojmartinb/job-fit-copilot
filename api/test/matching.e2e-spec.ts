import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { fakeEmbedding } from './support/fake-embeddings.js';
import {
  SYNTHETIC_CV_TEXT,
  SYNTHETIC_REDACT_TERMS,
} from './support/synthetic-cv.js';
import { validRequirements } from './support/valid-requirements.js';

// Requires the local database with the migrations applied (`docker compose up
// -d --wait`, then `npm run migration:run`; this suite also runs them). The
// LLM is a fake: deterministic bag-of-words embeddings and a scripted judge
// that reads the prompt, so there is no network call and no real key.
process.env.GEMINI_API_KEY = 'test-key';
process.env.DATABASE_URL = 'postgres://jfc:jfc@localhost:5432/jfc';
process.env.PORT = '3003';

const { AppModule } = await import('../src/app.module.js');
const { LlmService } = await import('../src/llm/llm.service.js');
const { LlmError } = await import('../src/llm/llm.error.js');

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const requirement = (
  name: string,
  category: 'framework' | 'cloud' | 'language',
  importance: 'required' | 'preferred',
  minYears: number | null = null,
) => ({
  category,
  name,
  importance,
  minYears,
  quote: `experience with ${name}`,
});

const LATAM_JOB = validRequirements({
  location: { allowedRegions: ['LATAM'], usOnly: false, notes: null },
  timezone: 'UTC-3',
  requirements: [
    requirement('RabbitMQ', 'framework', 'required', 2),
    requirement('Kubernetes', 'cloud', 'required'),
    requirement('AWS Lambda', 'cloud', 'preferred'),
    requirement('COBOL', 'language', 'preferred'),
  ],
});

const US_JOB = validRequirements({
  location: {
    allowedRegions: [],
    usOnly: true,
    notes: 'Remote within the US',
  },
  workAuthorization: {
    required: true,
    country: 'United States',
    sponsorshipOffered: false,
  },
  timezone: 'EST business hours',
  requirements: [requirement('RabbitMQ', 'framework', 'required')],
});

interface PromptItem {
  index: number;
  name: string;
  evidenceIds: string[];
}

/** Extracts the JSON array between two markers of the judgment prompt. */
function dataBlock<T>(prompt: string, name: string): T[] {
  const match = new RegExp(
    `<<<${name}_START_[0-9a-f]+>>>\\n(.*)\\n<<<${name}_END_[0-9a-f]+>>>`,
  ).exec(prompt);
  return JSON.parse(match![1]!) as T[];
}

describe('Matching API (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  const label = `e2e-match-${randomUUID()}`;
  const jobIds: string[] = [];
  let candidateId = '';
  let latamJobId = '';
  let usJobId = '';

  const embed = vi.fn(async (texts: string[], _options?: unknown) =>
    texts.map((text) => fakeEmbedding(text)),
  );
  /** Covers a requirement when a listed evidence text mentions its name. */
  const generateJson = vi.fn(
    async (
      prompt: string,
      schema: { parse: (value: unknown) => unknown },
    ): Promise<unknown> => {
      const requirements = dataBlock<PromptItem>(prompt, 'REQUIREMENTS');
      const evidence = new Map(
        dataBlock<{ id: string; text: string }>(prompt, 'EVIDENCE').map((e) => [
          e.id,
          e.text,
        ]),
      );
      return schema.parse({
        judgments: requirements.map((r) => {
          const hit = r.evidenceIds.find((id) =>
            evidence.get(id)!.toLowerCase().includes(r.name.toLowerCase()),
          );
          return hit === undefined
            ? {
                requirementIndex: r.index,
                verdict: 'missing',
                rationale: 'Nothing in the evidence.',
                citedEvidenceIds: [],
              }
            : {
                requirementIndex: r.index,
                verdict: 'covered',
                rationale: `The evidence mentions ${r.name}.`,
                citedEvidenceIds: [hit],
              };
        }),
      });
    },
  );

  const http = () => request(app.getHttpServer());
  const post = (jobId: string, body: unknown = { candidateId }) =>
    http()
      .post(`/jobs/${jobId}/match`)
      .send(body as object);
  const matchRows = async (jobId: string) =>
    (await dataSource.query(
      'SELECT id FROM matches WHERE job_id = $1 ORDER BY created_at',
      [jobId],
    )) as { id: string }[];
  const insertJob = async (requirements: object) => {
    const [{ id }] = await dataSource.query(
      `INSERT INTO jobs (raw_text, requirements, model) VALUES ($1, $2, 'fake') RETURNING id`,
      ['A synthetic posting stored directly.', JSON.stringify(requirements)],
    );
    jobIds.push(id as string);
    return id as string;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LlmService)
      .useValue({ embed, generateJson })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    await dataSource.runMigrations();

    const ingested = await http()
      .post('/profile/cv')
      .send({
        label,
        text: SYNTHETIC_CV_TEXT,
        redactTerms: SYNTHETIC_REDACT_TERMS,
        profile: {
          countryCode: 'ar',
          authorizedCountries: ['AR'],
          utcOffsetMinutes: -180,
        },
      });
    expect(ingested.status).toBe(201);
    candidateId = ingested.body.candidateId as string;
    latamJobId = await insertJob(LATAM_JOB);
    usJobId = await insertJob(US_JOB);
  });

  afterAll(async () => {
    // Matches go with their jobs and candidates (ON DELETE CASCADE).
    await dataSource.query('DELETE FROM jobs WHERE id = ANY($1)', [jobIds]);
    await dataSource.query('DELETE FROM candidates WHERE label = $1', [label]);
    await app.close();
  });

  beforeEach(() => {
    embed.mockClear();
    generateJson.mockClear();
  });

  it('stores the candidate attributes sent with the CV', async () => {
    const [row] = await dataSource.query(
      'SELECT country_code, authorized_countries, utc_offset_minutes FROM candidates WHERE id = $1',
      [candidateId],
    );
    expect(row).toEqual({
      country_code: 'AR',
      authorized_countries: ['AR'],
      utc_offset_minutes: -180,
    });
  });

  it('POST /jobs/:jobId/match returns 201 with the judged requirements, closest evidence first', async () => {
    const res = await post(latamJobId);

    expect(res.status).toBe(201);
    expect(Object.keys(res.body)).toEqual([
      'matchId',
      'jobId',
      'candidateId',
      'flags',
      'requirements',
      'summary',
      'meta',
    ]);
    expect(res.body).toMatchObject({
      jobId: latamJobId,
      candidateId,
      flags: [],
      summary: {
        covered: 3,
        partial: 0,
        missing: 1,
        scorePct: 83.3,
        recommendation: 'apply',
      },
      meta: { model: 'gemini-3.5-flash', downgradedUngrounded: 0 },
    });
    const requirements = res.body.requirements as {
      index: number;
      name: string;
      verdict: string;
      citedEvidenceIds: string[];
      evidence: {
        id: string;
        source: string;
        text: string;
        distance: number;
      }[];
    }[];
    expect(requirements.map((r) => [r.name, r.verdict])).toEqual([
      ['RabbitMQ', 'covered'],
      ['Kubernetes', 'covered'],
      ['AWS Lambda', 'covered'],
      ['COBOL', 'missing'],
    ]);
    for (const r of requirements) {
      expect(r.evidence).toHaveLength(3);
      const distances = r.evidence.map((e) => e.distance);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
      expect(Object.keys(r.evidence[0]!).sort()).toEqual([
        'distance',
        'id',
        'source',
        'text',
      ]);
      const ids = r.evidence.map((e) => e.id);
      expect(r.citedEvidenceIds.every((id) => ids.includes(id))).toBe(true);
    }
    expect(requirements[0]!.evidence[0]!.text).toContain('RabbitMQ');
    expect(requirements[1]!.evidence[0]!.text).toContain('Kubernetes');
    // ONE embedding call (as queries) and ONE judgment call for 4 requirements.
    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0]![0]).toHaveLength(4);
    expect(embed.mock.calls[0]![1]).toEqual({ taskType: 'RETRIEVAL_QUERY' });
    expect(generateJson).toHaveBeenCalledTimes(1);
    // The result never carries the redacted PII placeholders' originals.
    expect(JSON.stringify(res.body)).not.toMatch(
      /alex\.example|Calle Ficticia/i,
    );
  });

  it('raises blockers for a US-only job and recommends skip', async () => {
    const res = await post(usJobId);

    expect(res.status).toBe(201);
    const flags = res.body.flags as {
      code: string;
      severity: string;
      source: string;
    }[];
    expect(flags.map((f) => `${f.code}:${f.severity}`)).toEqual([
      'us_only:blocker',
      'work_authorization:blocker',
      'timezone_overlap:info',
    ]);
    expect(flags[0]!.source).toContain('Remote within the US');
    expect(flags[2]!.source).toBe('timezone: "EST business hours"');
    expect(res.body.summary).toMatchObject({
      scorePct: 100,
      recommendation: 'skip',
    });
  });

  it('GET returns the stored result without calling the LLM or storing anything', async () => {
    const created = await post(latamJobId);
    const rowsBefore = (await matchRows(latamJobId)).length;
    embed.mockClear();
    generateJson.mockClear();

    const res = await http().get(
      `/jobs/${latamJobId}/match?candidateId=${candidateId}`,
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual(created.body);
    expect(embed).not.toHaveBeenCalled();
    expect(generateJson).not.toHaveBeenCalled();
    expect((await matchRows(latamJobId)).length).toBe(rowsBefore);
  });

  it('GET returns the latest of several stored matches', async () => {
    const first = await post(usJobId);
    const second = await post(usJobId);

    const res = await http().get(
      `/jobs/${usJobId}/match?candidateId=${candidateId}`,
    );

    expect(second.body.matchId).not.toBe(first.body.matchId);
    expect(res.body.matchId).toBe(second.body.matchId);
  });

  it('answers 404 when no match is stored, or the job or candidate is unknown', async () => {
    const fresh = await insertJob(LATAM_JOB);

    await http()
      .get(`/jobs/${fresh}/match?candidateId=${candidateId}`)
      .expect(404);
    await http()
      .get(`/jobs/${UNKNOWN_ID}/match?candidateId=${candidateId}`)
      .expect(404);
    await http()
      .get(`/jobs/${latamJobId}/match?candidateId=${UNKNOWN_ID}`)
      .expect(404);
  });

  it('POST answers 404 for an unknown job or candidate without calling the LLM or storing', async () => {
    await post(UNKNOWN_ID).expect(404);
    await post(latamJobId, { candidateId: UNKNOWN_ID }).expect(404);

    expect(embed).not.toHaveBeenCalled();
    expect(generateJson).not.toHaveBeenCalled();
    expect(await matchRows(UNKNOWN_ID)).toHaveLength(0);
  });

  it('answers 400 for invalid uuids and bodies', async () => {
    await post('not-a-uuid').expect(400);
    await post(latamJobId, {}).expect(400);
    await post(latamJobId, { candidateId: 'nope' }).expect(400);
    await http().get(`/jobs/${latamJobId}/match`).expect(400);
    await http().get(`/jobs/${latamJobId}/match?candidateId=nope`).expect(400);
    await http()
      .get(`/jobs/not-a-uuid/match?candidateId=${candidateId}`)
      .expect(400);

    expect(embed).not.toHaveBeenCalled();
    expect(generateJson).not.toHaveBeenCalled();
  });

  it('drops hallucinated citations and downgrades ungrounded verdicts', async () => {
    const jobId = await insertJob(
      validRequirements({
        requirements: [requirement('RabbitMQ', 'framework', 'required')],
      }),
    );
    generateJson.mockResolvedValueOnce({
      judgments: [
        {
          requirementIndex: 0,
          verdict: 'covered',
          rationale: 'Trust me.',
          citedEvidenceIds: [randomUUID()],
        },
      ],
    });

    const res = await post(jobId);

    expect(res.status).toBe(201);
    expect(res.body.requirements[0]).toMatchObject({
      verdict: 'missing',
      citedEvidenceIds: [],
    });
    expect(res.body.meta.downgradedUngrounded).toBe(1);
    expect(res.body.summary).toMatchObject({
      covered: 0,
      missing: 1,
      scorePct: 0,
    });
  });

  it('maps LLM failures to their status and stores no match', async () => {
    const jobId = await insertJob(LATAM_JOB);
    generateJson.mockRejectedValueOnce(
      new LlmError('invalid_output', 'Gemini returned invalid output'),
    );

    const res = await post(jobId);

    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({
      error: 'llm_error',
      kind: 'invalid_output',
    });
    expect(await matchRows(jobId)).toHaveLength(0);

    embed.mockRejectedValueOnce(new LlmError('rate_limited', 'limited'));
    expect((await post(jobId)).status).toBe(429);
    expect(await matchRows(jobId)).toHaveLength(0);
  });

  it('PATCH /profile/:id changes the attributes the next match uses', async () => {
    const jobId = await insertJob(US_JOB);

    const patched = await http()
      .patch(`/profile/${candidateId}`)
      .send({ authorizedCountries: ['AR', 'us'], utcOffsetMinutes: null });
    expect(patched.status).toBe(200);
    expect(patched.body).toEqual({
      candidateId,
      countryCode: 'AR',
      authorizedCountries: ['AR', 'US'],
      utcOffsetMinutes: null,
    });

    const res = await post(jobId);
    expect(
      (res.body.flags as { code: string; severity: string }[]).map(
        (f) => `${f.code}:${f.severity}`,
      ),
    ).toEqual(['candidate_profile_incomplete:info']);
    expect(res.body.summary.recommendation).toBe('apply');

    // Restore for the remaining tests.
    await http()
      .patch(`/profile/${candidateId}`)
      .send({ authorizedCountries: ['AR'], utcOffsetMinutes: -180 })
      .expect(200);
  });

  it('removes matches when their job is deleted', async () => {
    const jobId = await insertJob(LATAM_JOB);
    await post(jobId).expect(201);
    expect(await matchRows(jobId)).toHaveLength(1);

    await dataSource.query('DELETE FROM jobs WHERE id = $1', [jobId]);

    expect(await matchRows(jobId)).toHaveLength(0);
  });

  it('removes matches when their candidate is deleted', async () => {
    const other = await http()
      .post('/profile/cv')
      .send({
        label: `${label}-other`,
        text: SYNTHETIC_CV_TEXT,
        redactTerms: SYNTHETIC_REDACT_TERMS,
      });
    const otherId = other.body.candidateId as string;
    const jobId = await insertJob(LATAM_JOB);
    await post(jobId, { candidateId: otherId }).expect(201);
    expect(await matchRows(jobId)).toHaveLength(1);

    await http().delete(`/profile/${otherId}`).expect(204);

    expect(await matchRows(jobId)).toHaveLength(0);
  });
});
