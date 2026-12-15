import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { fakeEmbedding } from './support/fake-embeddings.js';
import {
  SYNTHETIC_CV_TEXT,
  SYNTHETIC_PII,
  SYNTHETIC_REDACT_TERMS,
} from './support/synthetic-cv.js';

// Requires the local database (`docker compose up -d --wait` at the repository
// root). The LLM is replaced by a fake that records every text it receives and
// returns deterministic 3072-dimension vectors, so there is no network call and
// no real key. Env values are set here so the test does not depend on the
// developer's secrets file.
process.env.GEMINI_API_KEY = 'test-key';
process.env.DATABASE_URL = 'postgres://jfc:jfc@localhost:5432/jfc';
process.env.PORT = '3002';

const { AppModule } = await import('../src/app.module.js');
const { LlmService } = await import('../src/llm/llm.service.js');
const { LlmError } = await import('../src/llm/llm.error.js');

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const OTHER_CV = `SUMMARY
Data analyst who builds dashboards and forecasting models for retail teams in spreadsheets and SQL.

EXPERIENCE
Globex Analytics | Data Analyst | 2015 – 2020
- Built weekly sales dashboards with SQL and Tableau for regional managers.
- Produced demand forecasts with Python and pandas for the planning team.
`;

interface EvidenceBody {
  count: number;
  evidence: { id: string; source: string; text: string }[];
}

describe('Profile API (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  const embeddedTexts: string[] = [];
  const embedCalls: { taskType?: string }[] = [];
  const embed = vi.fn(
    async (texts: string[], options?: { taskType?: string }) => {
      embeddedTexts.push(...texts);
      embedCalls.push({ taskType: options?.taskType });
      return texts.map((text) => fakeEmbedding(text));
    },
  );
  const runLabel = `e2e-${randomUUID()}`;
  const labels = [
    runLabel,
    `${runLabel}-other`,
    `${runLabel}-fail`,
    `${runLabel}-attrs`,
  ];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LlmService)
      .useValue({ embed })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    await dataSource.runMigrations();
  });

  afterAll(async () => {
    // Evidence goes with its candidate (ON DELETE CASCADE).
    await dataSource.query('DELETE FROM candidates WHERE label = ANY($1)', [
      labels,
    ]);
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  const ingest = (label: string, text = SYNTHETIC_CV_TEXT) =>
    http()
      .post('/profile/cv')
      .send({ label, text, redactTerms: SYNTHETIC_REDACT_TERMS });

  const evidenceCount = async (candidateId: string) => {
    const [{ count }] = await dataSource.query(
      'SELECT count(*)::int AS count FROM evidence WHERE candidate_id = $1',
      [candidateId],
    );
    return count as number;
  };

  let candidateId = '';
  let chunks = 0;

  it('POST /profile/cv returns 201 with counts only and stores the evidence', async () => {
    const res = await ingest(runLabel);

    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual([
      'candidateId',
      'chunks',
      'redactions',
    ]);
    expect(res.body.candidateId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.chunks).toBeGreaterThanOrEqual(12);
    expect(res.body.redactions).toEqual({
      email: 1,
      phone: 2,
      url: 2,
      term: expect.any(Number),
    });
    candidateId = res.body.candidateId;
    chunks = res.body.chunks;
    expect(await evidenceCount(candidateId)).toBe(chunks);
    // Vectors are stored with the declared dimension.
    const [{ dims }] = await dataSource.query(
      'SELECT vector_dims(embedding) AS dims FROM evidence WHERE candidate_id = $1 LIMIT 1',
      [candidateId],
    );
    expect(dims).toBe(3072);
    // Documents were embedded as documents.
    expect(embedCalls.at(-1)).toEqual({ taskType: 'RETRIEVAL_DOCUMENT' });
  });

  it('never sent or stored any synthetic PII', async () => {
    const sent = embeddedTexts.join('\n').toLowerCase();
    const rows = await dataSource.query(
      `SELECT to_jsonb(e) - 'embedding' AS row FROM evidence e WHERE candidate_id = $1`,
      [candidateId],
    );
    const candidates = await dataSource.query(
      'SELECT to_jsonb(c) AS row FROM candidates c WHERE id = $1',
      [candidateId],
    );
    const stored = JSON.stringify([rows, candidates]).toLowerCase();
    expect(sent).not.toBe('');
    expect(rows).toHaveLength(chunks);
    for (const secret of SYNTHETIC_PII) {
      expect(sent).not.toContain(secret.toLowerCase());
      expect(stored).not.toContain(secret.toLowerCase());
    }
    // Redaction ran before embedding: placeholders, not values, were sent.
    expect(sent).toContain('[redacted]');
  });

  it('POST /profile/cv/preview returns the redacted text with no embedding and no write', async () => {
    const counts = async () => {
      const [row] = await dataSource.query(
        `SELECT (SELECT count(*)::int FROM candidates) AS candidates,
                (SELECT count(*)::int FROM evidence) AS evidence`,
      );
      return row as { candidates: number; evidence: number };
    };
    const before = await counts();
    const embedsBefore = embed.mock.calls.length;
    const previewLabel = `${runLabel}-preview`;

    const res = await http().post('/profile/cv/preview').send({
      label: previewLabel,
      text: SYNTHETIC_CV_TEXT,
      redactTerms: SYNTHETIC_REDACT_TERMS,
    });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual([
      'chunkCount',
      'redactedText',
      'redactions',
    ]);
    expect(res.body.chunkCount).toBe(chunks);
    expect(res.body.redactions).toEqual({
      email: 1,
      phone: 2,
      url: 2,
      term: expect.any(Number),
    });
    for (const secret of SYNTHETIC_PII) {
      expect(res.body.redactedText.toLowerCase()).not.toContain(
        secret.toLowerCase(),
      );
    }
    expect(embed.mock.calls.length).toBe(embedsBefore);
    expect(await counts()).toEqual(before);
    const [{ count }] = await dataSource.query(
      'SELECT count(*)::int AS count FROM candidates WHERE label = $1',
      [previewLabel],
    );
    expect(count).toBe(0);
    await http()
      .post('/profile/cv/preview')
      .send({ label: 'me', text: 'x'.repeat(199) })
      .expect(400);
  });

  it('GET /profile/:id/evidence lists the evidence in CV order without vectors', async () => {
    const res = await http().get(`/profile/${candidateId}/evidence`);

    expect(res.status).toBe(200);
    const body = res.body as EvidenceBody;
    expect(body.count).toBe(chunks);
    expect(body.evidence).toHaveLength(chunks);
    for (const item of body.evidence) {
      expect(Object.keys(item).sort()).toEqual(['id', 'source', 'text']);
    }
    expect(body.evidence[0]!.source).toBe('Header');
    const sections = body.evidence.map((item) => item.source.split(' — ')[0]);
    expect(sections.indexOf('Summary')).toBeLessThan(
      sections.indexOf('Experience'),
    );
    expect(sections.indexOf('Experience')).toBeLessThan(
      sections.indexOf('Education'),
    );
    expect(sections.indexOf('Education')).toBeLessThan(
      sections.indexOf('Skills'),
    );
    expect(JSON.stringify(body)).not.toContain('embedding');
  });

  it('POST /profile/:id/search orders by ascending cosine distance and filters by candidate', async () => {
    const other = await ingest(`${runLabel}-other`, OTHER_CV.padEnd(220, ' '));
    expect(other.status).toBe(201);

    const res = await http()
      .post(`/profile/${candidateId}/search`)
      .send({ query: 'RabbitMQ message queues with dead-letter retries' });

    expect(res.status).toBe(200);
    expect(embedCalls.at(-1)).toEqual({ taskType: 'RETRIEVAL_QUERY' });
    const { results } = res.body as {
      results: { id: string; source: string; text: string; distance: number }[];
    };
    expect(results).toHaveLength(3);
    expect(results[0]!.text).toContain('RabbitMQ');
    expect(results[0]!.source).toContain('Northwind Logistics');
    const distances = results.map((r) => r.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(distances[0]).toBeLessThan(distances[2]!);
    for (const r of results) {
      expect(Object.keys(r).sort()).toEqual([
        'distance',
        'id',
        'source',
        'text',
      ]);
      expect(r.distance).toEqual(expect.any(Number));
    }
    // Only this candidate's evidence, never the other candidate's.
    const ids = new Set(
      (
        (await http().get(`/profile/${candidateId}/evidence`))
          .body as EvidenceBody
      ).evidence.map((item) => item.id),
    );
    expect(results.every((r) => ids.has(r.id))).toBe(true);
  });

  it('finds an item at distance ~0 when the query equals its embedded text, and honors limit', async () => {
    const list = (await http().get(`/profile/${candidateId}/evidence`))
      .body as EvidenceBody;
    const target = list.evidence.find((item) => item.text.includes('Lambda'))!;

    const res = await http()
      .post(`/profile/${candidateId}/search`)
      .send({ query: `${target.source}\n${target.text}`, limit: 1 });

    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(1);
    expect(res.body.results[0].id).toBe(target.id);
    expect(res.body.results[0].distance).toBeLessThan(1e-6);

    const ten = await http()
      .post(`/profile/${candidateId}/search`)
      .send({ query: 'anything', limit: 10 });
    expect(ten.body.results).toHaveLength(10);
  });

  it('redacts the search query before embedding it', async () => {
    await http()
      .post(`/profile/${candidateId}/search`)
      .send({ query: 'kubernetes jane.doe@example.com' })
      .expect(200);

    expect(embeddedTexts.at(-1)).toBe('kubernetes [EMAIL]');
  });

  it('re-ingesting the same label replaces the evidence without duplicates', async () => {
    const before = (await http().get(`/profile/${candidateId}/evidence`))
      .body as EvidenceBody;

    const again = await ingest(runLabel);

    expect(again.status).toBe(201);
    expect(again.body.candidateId).toBe(candidateId);
    expect(again.body.chunks).toBe(chunks);
    expect(await evidenceCount(candidateId)).toBe(chunks);
    const [{ count }] = await dataSource.query(
      'SELECT count(*)::int AS count FROM candidates WHERE label = $1',
      [runLabel],
    );
    expect(count).toBe(1);
    const after = (await http().get(`/profile/${candidateId}/evidence`))
      .body as EvidenceBody;
    expect(after.count).toBe(before.count);
    const beforeIds = new Set(before.evidence.map((item) => item.id));
    expect(after.evidence.some((item) => beforeIds.has(item.id))).toBe(false);
  });

  it('re-ingesting different text replaces the old evidence', async () => {
    const res = await ingest(runLabel, OTHER_CV.padEnd(220, ' '));

    expect(res.status).toBe(201);
    expect(res.body.candidateId).toBe(candidateId);
    const list = (await http().get(`/profile/${candidateId}/evidence`))
      .body as EvidenceBody;
    expect(list.count).toBe(res.body.chunks);
    expect(JSON.stringify(list)).toContain('Globex Analytics');
    expect(JSON.stringify(list)).not.toContain('RabbitMQ');
    chunks = res.body.chunks;
  });

  it('keeps the old evidence when embedding fails', async () => {
    const created = await ingest(`${runLabel}-fail`);
    expect(created.status).toBe(201);
    const failId = created.body.candidateId as string;
    const before = await evidenceCount(failId);
    embed.mockRejectedValueOnce(
      new LlmError('rate_limited', 'Gemini embedContent failed: rate_limited'),
    );

    const res = await ingest(`${runLabel}-fail`, OTHER_CV.padEnd(220, ' '));

    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({
      error: 'llm_error',
      kind: 'rate_limited',
    });
    expect(await evidenceCount(failId)).toBe(before);
  });

  it('rejects invalid bodies with 400 and stores nothing', async () => {
    const [{ count: before }] = await dataSource.query(
      'SELECT count(*)::int AS count FROM candidates',
    );
    const calls = embed.mock.calls.length;

    const short = await http()
      .post('/profile/cv')
      .send({
        label: runLabel,
        text: 'short secret text',
        redactTerms: ['Secret Name'],
      });
    expect(short.status).toBe(400);
    expect(JSON.stringify(short.body)).not.toMatch(/secret/i);
    await http()
      .post('/profile/cv')
      .send({ text: SYNTHETIC_CV_TEXT })
      .expect(400);
    await http()
      .post('/profile/cv')
      .send({
        label: runLabel,
        text: SYNTHETIC_CV_TEXT,
        redactTerms: ['x'.repeat(201)],
      })
      .expect(400);

    const [{ count: after }] = await dataSource.query(
      'SELECT count(*)::int AS count FROM candidates',
    );
    expect(after).toBe(before);
    expect(embed.mock.calls.length).toBe(calls);
  });

  it('answers 404 for an unknown candidate and 400 for an invalid uuid', async () => {
    await http().get(`/profile/${UNKNOWN_ID}/evidence`).expect(404);
    await http()
      .post(`/profile/${UNKNOWN_ID}/search`)
      .send({ query: 'q' })
      .expect(404);
    await http().delete(`/profile/${UNKNOWN_ID}`).expect(404);
    await http().get('/profile/not-a-uuid/evidence').expect(400);
    await http()
      .post('/profile/not-a-uuid/search')
      .send({ query: 'q' })
      .expect(400);
    await http().delete('/profile/not-a-uuid').expect(400);
  });

  it('does not call the LLM when searching an unknown candidate', async () => {
    const calls = embed.mock.calls.length;

    await http()
      .post(`/profile/${UNKNOWN_ID}/search`)
      .send({ query: 'q' })
      .expect(404);

    expect(embed.mock.calls.length).toBe(calls);
  });

  it('stores candidate attributes on ingest, updates them on re-ingest and with PATCH', async () => {
    const attrs = `${runLabel}-attrs`;
    const read = async (id: string) =>
      (
        await dataSource.query(
          'SELECT country_code, authorized_countries, utc_offset_minutes FROM candidates WHERE id = $1',
          [id],
        )
      )[0] as object;

    const first = await http()
      .post('/profile/cv')
      .send({
        label: attrs,
        text: SYNTHETIC_CV_TEXT,
        redactTerms: SYNTHETIC_REDACT_TERMS,
        profile: {
          countryCode: 'ar',
          authorizedCountries: ['ar', 'AR', 'us'],
          utcOffsetMinutes: -180,
        },
      });
    expect(first.status).toBe(201);
    expect(Object.keys(first.body).sort()).toEqual([
      'candidateId',
      'chunks',
      'redactions',
    ]);
    const id = first.body.candidateId as string;
    expect(await read(id)).toEqual({
      country_code: 'AR',
      authorized_countries: ['AR', 'US'],
      utc_offset_minutes: -180,
    });

    // Re-ingest without a profile leaves them alone; with one it updates only what is given.
    await ingest(attrs).expect(201);
    expect(await read(id)).toMatchObject({ country_code: 'AR' });
    await http()
      .post('/profile/cv')
      .send({
        label: attrs,
        text: SYNTHETIC_CV_TEXT,
        redactTerms: SYNTHETIC_REDACT_TERMS,
        profile: { countryCode: 'UY' },
      })
      .expect(201);
    expect(await read(id)).toEqual({
      country_code: 'UY',
      authorized_countries: ['AR', 'US'],
      utc_offset_minutes: -180,
    });

    const patched = await http().patch(`/profile/${id}`).send({
      countryCode: null,
      authorizedCountries: [],
      utcOffsetMinutes: 60,
    });
    expect(patched.status).toBe(200);
    expect(patched.body).toEqual({
      candidateId: id,
      countryCode: null,
      authorizedCountries: [],
      utcOffsetMinutes: 60,
    });
    expect(await read(id)).toEqual({
      country_code: null,
      authorized_countries: [],
      utc_offset_minutes: 60,
    });

    await http().patch(`/profile/${id}`).send({}).expect(400);
    await http()
      .patch(`/profile/${id}`)
      .send({ countryCode: 'ARG' })
      .expect(400);
    await http()
      .patch(`/profile/${UNKNOWN_ID}`)
      .send({ countryCode: 'AR' })
      .expect(404);
    await http()
      .patch('/profile/not-a-uuid')
      .send({ countryCode: 'AR' })
      .expect(400);
    expect(await read(id)).toMatchObject({ utc_offset_minutes: 60 });
  });

  it('GET /profile lists the candidate with its evidence count and no CV content', async () => {
    const res = await http().get('/profile');

    expect(res.status).toBe(200);
    const { candidates } = res.body as {
      candidates: {
        id: string;
        label: string;
        evidenceCount: number;
        createdAt: string;
      }[];
    };
    const mine = candidates.find((c) => c.id === candidateId);
    expect(mine).toEqual({
      id: candidateId,
      label: runLabel,
      evidenceCount: chunks,
      createdAt: expect.any(String),
    });
    expect(Number.isNaN(Date.parse(mine!.createdAt))).toBe(false);
    for (const c of candidates) {
      expect(Object.keys(c).sort()).toEqual([
        'createdAt',
        'evidenceCount',
        'id',
        'label',
      ]);
    }
    const times = candidates.map((c) => Date.parse(c.createdAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const body = JSON.stringify(res.body).toLowerCase();
    expect(body).not.toContain('embedding');
    for (const secret of SYNTHETIC_PII) {
      expect(body).not.toContain(secret.toLowerCase());
    }
  });

  it('DELETE /profile/:id returns 204 and cascades to the evidence', async () => {
    expect(await evidenceCount(candidateId)).toBeGreaterThan(0);

    const res = await http().delete(`/profile/${candidateId}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await evidenceCount(candidateId)).toBe(0);
    const rows = await dataSource.query(
      'SELECT 1 FROM candidates WHERE id = $1',
      [candidateId],
    );
    expect(rows).toHaveLength(0);
    await http().get(`/profile/${candidateId}/evidence`).expect(404);
    await http().delete(`/profile/${candidateId}`).expect(404);
  });
});
