import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { JobsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';

describe('JobsController', () => {
  let app: INestApplication<App>;
  const jobs = { create: vi.fn(), findOne: vi.fn(), listRecent: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [JobsController],
      providers: [{ provide: JobsService, useValue: jobs }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const fn of Object.values(jobs)) fn.mockReset();
  });

  it('GET /jobs returns the recent list and does not hit GET /jobs/:id', async () => {
    const body = {
      jobs: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Engineer',
          company: null,
          createdAt: '2026-01-02T03:04:05.000Z',
        },
      ],
    };
    jobs.listRecent.mockResolvedValue(body);

    const res = await request(app.getHttpServer()).get('/jobs');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(body);
    expect(jobs.findOne).not.toHaveBeenCalled();
    expect(jobs.listRecent).toHaveBeenCalledWith(undefined);
  });

  it('GET /jobs?candidateId= passes the candidate to the service and returns its answer', async () => {
    const candidateId = '22222222-2222-4222-8222-222222222222';
    const body = {
      jobs: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Engineer',
          company: null,
          createdAt: '2026-01-02T03:04:05.000Z',
          match: { recommendation: 'apply', score: 80 },
        },
      ],
    };
    jobs.listRecent.mockResolvedValue(body);

    const res = await request(app.getHttpServer()).get(
      `/jobs?candidateId=${candidateId}`,
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual(body);
    expect(jobs.listRecent).toHaveBeenCalledWith(candidateId);
  });

  it.each(['not-a-uuid', ''])(
    'GET /jobs?candidateId=%j returns 400 without hitting the service',
    async (value) => {
      const res = await request(app.getHttpServer()).get(
        `/jobs?candidateId=${value}`,
      );

      expect(res.status).toBe(400);
      expect(jobs.listRecent).not.toHaveBeenCalled();
    },
  );

  it('GET /jobs/:id still validates the uuid (previous behavior)', async () => {
    const res = await request(app.getHttpServer()).get('/jobs/not-a-uuid');

    expect(res.status).toBe(400);
    expect(jobs.findOne).not.toHaveBeenCalled();
  });
});
