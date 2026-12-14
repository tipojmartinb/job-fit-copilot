import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { validRequirements } from './support/valid-requirements.js';

// Requires the local database: run `docker compose up -d --wait` from the
// repository root before `npm run test:e2e`. Env values are provided here so
// the test does not depend on the developer's secrets file. The Gemini key is
// a dummy: the LLM is replaced by a fake, so there is no network call.
const API_KEY = 'test-key';
const DB_URL = 'postgres://jfc:jfc@localhost:5432/jfc';
process.env.GEMINI_API_KEY = API_KEY;
process.env.DATABASE_URL = DB_URL;
process.env.PORT = '3001';

const { AppModule } = await import('../src/app.module.js');
const { LlmService } = await import('../src/llm/llm.service.js');
const { LlmError } = await import('../src/llm/llm.error.js');
const { migrations } = await import('../src/database/migrations/index.js');

const POSTING = `Senior Backend Engineer at Company A. We are looking for someone with 6+ years of experience building APIs.
You will work with NestJS and PostgreSQL, fully remote, open to candidates in LATAM.
${'We value ownership and clear communication. '.repeat(6)}`;

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('Jobs API (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  const generateJson = vi.fn();
  const createdIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LlmService)
      .useValue({ generateJson })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    // The e2e applies the migrations itself (the schema is not synchronized).
    expect(migrations.length).toBeGreaterThan(0);
    await dataSource.runMigrations();
  });

  afterAll(async () => {
    if (createdIds.length > 0) {
      await dataSource.query('DELETE FROM jobs WHERE id = ANY($1)', [
        createdIds,
      ]);
    }
    await app.close();
  });

  beforeEach(() => {
    generateJson.mockReset();
  });

  async function post(text: unknown) {
    return request(app.getHttpServer()).post('/jobs').send({ text });
  }

  it('POST /jobs returns 201, persists the job and GET /jobs/:id returns it', async () => {
    const llmResult = validRequirements({
      requirements: [
        {
          category: 'framework',
          name: 'NestJS',
          importance: 'required',
          minYears: null,
          quote: 'work with NestJS and PostgreSQL',
        },
        {
          category: 'cloud',
          name: 'Kubernetes',
          importance: 'required',
          minYears: null,
          quote: 'a quote that is not in the posting',
        },
      ],
    });
    generateJson.mockResolvedValue(llmResult);

    const res = await post(`  ${POSTING}  `).then((r) => r);

    expect(res.status).toBe(201);
    createdIds.push(res.body.id);
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.requirements.requirements).toHaveLength(1);
    expect(res.body.requirements.requirements[0].name).toBe('NestJS');
    expect(res.body.meta).toEqual({
      model: 'gemini-3.5-flash',
      droppedUngrounded: 1,
      elapsedMs: expect.any(Number),
    });
    expect(generateJson).toHaveBeenCalledTimes(1);

    const fetched = await request(app.getHttpServer())
      .get(`/jobs/${res.body.id}`)
      .expect(200);
    expect(fetched.body).toEqual({
      id: res.body.id,
      requirements: res.body.requirements,
      model: 'gemini-3.5-flash',
      createdAt: expect.any(String),
    });
  });

  it('stores the trimmed text and never a secret', async () => {
    generateJson.mockResolvedValue(validRequirements());

    const res = await post(`  ${POSTING}  `);
    expect(res.status).toBe(201);
    createdIds.push(res.body.id);

    const rows = await dataSource.query('SELECT * FROM jobs WHERE id = $1', [
      res.body.id,
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].raw_text).toBe(POSTING.trim());
    expect(rows[0].model).toBe('gemini-3.5-flash');
    const stored = JSON.stringify(rows[0]);
    expect(stored).not.toContain(API_KEY);
    expect(stored).not.toContain(DB_URL);
    expect(stored).not.toContain('jfc:jfc');
  });

  it.each([
    ['too short', 'x'.repeat(199)],
    ['empty after trimming', `   ${' '.repeat(300)}   `],
    ['too long', 'x'.repeat(20001)],
  ])('POST /jobs returns 400 for text that is %s', async (_label, text) => {
    const res = await post(text);

    expect(res.status).toBe(400);
    expect(res.body.message).toEqual([expect.stringMatching(/^text: /)]);
    expect(generateJson).not.toHaveBeenCalled();
  });

  it('POST /jobs returns 400 for a missing or non-string text', async () => {
    await request(app.getHttpServer()).post('/jobs').send({}).expect(400);
    await post(12345).then((res) => expect(res.status).toBe(400));
    expect(generateJson).not.toHaveBeenCalled();
  });

  it('accepts exactly 200 and 20000 characters', async () => {
    generateJson.mockResolvedValue(validRequirements());
    for (const length of [200, 20000]) {
      const res = await post('a'.repeat(length));
      expect(res.status).toBe(201);
      createdIds.push(res.body.id);
    }
  });

  it('GET /jobs/:id returns 404 for an unknown id', async () => {
    const res = await request(app.getHttpServer())
      .get(`/jobs/${UNKNOWN_ID}`)
      .expect(404);

    expect(res.body.statusCode).toBe(404);
  });

  it('GET /jobs/:id returns 400 for an invalid uuid', async () => {
    await request(app.getHttpServer()).get('/jobs/not-a-uuid').expect(400);
  });

  it.each([
    ['rate_limited', 429],
    ['invalid_output', 502],
    ['unavailable', 502],
  ] as const)(
    'maps an LLM %s failure to HTTP %i and stores nothing',
    async (kind, status) => {
      generateJson.mockRejectedValue(
        new LlmError(kind, `Gemini generateContent failed: ${kind}`),
      );
      const [{ count: before }] = await dataSource.query(
        'SELECT count(*)::int AS count FROM jobs',
      );

      const res = await post(POSTING);

      expect(res.status).toBe(status);
      expect(res.body).toEqual({
        statusCode: status,
        error: 'llm_error',
        kind,
        message: `Gemini generateContent failed: ${kind}`,
      });
      const [{ count: after }] = await dataSource.query(
        'SELECT count(*)::int AS count FROM jobs',
      );
      expect(after).toBe(before);
    },
  );

  it('GET /jobs lists the newest jobs first with title and company only', async () => {
    generateJson.mockResolvedValue(
      validRequirements({ title: 'Older role', company: 'Company A' }),
    );
    const older = await post(POSTING);
    generateJson.mockResolvedValue(
      validRequirements({ title: 'Newer role', company: null }),
    );
    const newer = await post(POSTING);
    expect([older.status, newer.status]).toEqual([201, 201]);
    createdIds.push(older.body.id, newer.body.id);

    const res = await request(app.getHttpServer()).get('/jobs').expect(200);

    const { jobs } = res.body as {
      jobs: {
        id: string;
        title: string;
        company: string | null;
        createdAt: string;
      }[];
    };
    expect(jobs.length).toBeLessThanOrEqual(20);
    const ids = jobs.map((job) => job.id);
    expect(ids).toContain(older.body.id);
    expect(ids).toContain(newer.body.id);
    expect(ids.indexOf(newer.body.id)).toBeLessThan(ids.indexOf(older.body.id));
    expect(jobs.find((job) => job.id === newer.body.id)).toEqual({
      id: newer.body.id,
      title: 'Newer role',
      company: null,
      createdAt: expect.any(String),
    });
    expect(jobs.find((job) => job.id === older.body.id)).toMatchObject({
      title: 'Older role',
      company: 'Company A',
    });
    const times = jobs.map((job) => Date.parse(job.createdAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    for (const job of jobs) {
      expect(Object.keys(job).sort()).toEqual([
        'company',
        'createdAt',
        'id',
        'title',
      ]);
    }
    expect(JSON.stringify(res.body)).not.toContain('NestJS');
    expect(JSON.stringify(res.body)).not.toContain('rawText');
  });

  it('GET /jobs returns at most 20 jobs', async () => {
    generateJson.mockResolvedValue(validRequirements());
    for (let i = 0; i < 21; i += 1) {
      const res = await post(POSTING);
      expect(res.status).toBe(201);
      createdIds.push(res.body.id);
    }

    const res = await request(app.getHttpServer()).get('/jobs').expect(200);

    expect(res.body.jobs).toHaveLength(20);
  });
});
