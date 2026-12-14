import { NotFoundException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { LlmError } from '../llm/llm.error.js';
import { MatchingController } from './matching.controller.js';
import { MatchingService } from './matching.service.js';

const JOB_ID = '22222222-2222-4222-8222-222222222222';
const CANDIDATE_ID = '11111111-1111-4111-8111-111111111111';

describe('MatchingController', () => {
  let app: INestApplication<App>;
  const matching = { match: vi.fn(), findLatest: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MatchingController],
      providers: [{ provide: MatchingService, useValue: matching }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const fn of Object.values(matching)) fn.mockReset();
  });

  const http = () => request(app.getHttpServer());

  describe('POST /jobs/:jobId/match', () => {
    it('computes the match and answers 201 with the result', async () => {
      const result = { matchId: 'm1', jobId: JOB_ID };
      matching.match.mockResolvedValue(result);

      const res = await http()
        .post(`/jobs/${JOB_ID}/match`)
        .send({ candidateId: CANDIDATE_ID });

      expect(res.status).toBe(201);
      expect(res.body).toEqual(result);
      expect(matching.match).toHaveBeenCalledWith(JOB_ID, CANDIDATE_ID);
    });

    it.each([
      ['a missing candidateId', {}],
      ['an invalid candidateId', { candidateId: 'nope' }],
      ['a non-string candidateId', { candidateId: 5 }],
    ])('rejects %s with 400', async (_name, body) => {
      const res = await http().post(`/jobs/${JOB_ID}/match`).send(body);

      expect(res.status).toBe(400);
      expect(matching.match).not.toHaveBeenCalled();
    });

    it('rejects an invalid job id with 400', async () => {
      await http()
        .post('/jobs/not-a-uuid/match')
        .send({ candidateId: CANDIDATE_ID })
        .expect(400);
      expect(matching.match).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown job or candidate', async () => {
      matching.match.mockRejectedValue(new NotFoundException('nope'));

      await http()
        .post(`/jobs/${JOB_ID}/match`)
        .send({ candidateId: CANDIDATE_ID })
        .expect(404);
    });

    it.each([
      ['rate_limited', 429],
      ['unavailable', 502],
      ['invalid_output', 502],
      ['unknown', 500],
    ] as const)('maps an LlmError of kind %s to %i', async (kind, status) => {
      matching.match.mockRejectedValue(new LlmError(kind, `failed: ${kind}`));

      const res = await http()
        .post(`/jobs/${JOB_ID}/match`)
        .send({ candidateId: CANDIDATE_ID });

      expect(res.status).toBe(status);
      expect(res.body).toMatchObject({ error: 'llm_error', kind });
    });
  });

  describe('GET /jobs/:jobId/match', () => {
    it('returns the latest stored result with 200', async () => {
      const result = { matchId: 'm1', jobId: JOB_ID };
      matching.findLatest.mockResolvedValue(result);

      const res = await http().get(
        `/jobs/${JOB_ID}/match?candidateId=${CANDIDATE_ID}`,
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual(result);
      expect(matching.findLatest).toHaveBeenCalledWith(JOB_ID, CANDIDATE_ID);
      expect(matching.match).not.toHaveBeenCalled();
    });

    it('answers 404 when nothing is stored', async () => {
      matching.findLatest.mockRejectedValue(new NotFoundException('none'));

      await http()
        .get(`/jobs/${JOB_ID}/match?candidateId=${CANDIDATE_ID}`)
        .expect(404);
    });

    it('rejects a missing or invalid candidateId and an invalid job id with 400', async () => {
      await http().get(`/jobs/${JOB_ID}/match`).expect(400);
      await http().get(`/jobs/${JOB_ID}/match?candidateId=nope`).expect(400);
      await http()
        .get(`/jobs/not-a-uuid/match?candidateId=${CANDIDATE_ID}`)
        .expect(400);
      expect(matching.findLatest).not.toHaveBeenCalled();
    });
  });
});
