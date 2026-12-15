import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { validRequirements } from '../../test/support/valid-requirements.js';
import { LlmError } from '../llm/llm.error.js';
import type { JobExtractionService } from './job-extraction.service.js';
import type { Job } from './job.entity.js';
import { JobsService } from './jobs.service.js';

const POSTING = 'A job posting text. '.repeat(20);
const ID = '5b6f2c1e-6f0e-4a57-9a43-2f6d6a8d9c10';

function setup() {
  const extract = vi.fn<JobExtractionService['extract']>();
  const save = vi.fn(async (job: Partial<Job>) => ({
    ...job,
    id: ID,
    createdAt: new Date('2026-01-02T03:04:05Z'),
  }));
  const findOneBy = vi.fn<(where: { id: string }) => Promise<Job | null>>();
  const find = vi.fn<(options: object) => Promise<Partial<Job>[]>>();
  const query = vi.fn<(sql: string, params: unknown[]) => Promise<unknown[]>>();
  const repo = {
    create: (value: Partial<Job>) => value,
    save,
    findOneBy,
    find,
    query,
  } as unknown as Repository<Job>;
  const service = new JobsService(
    { extract } as unknown as JobExtractionService,
    repo,
  );
  return { extract, save, findOneBy, find, query, service };
}

describe('JobsService', () => {
  describe('create', () => {
    it('extracts, stores the trimmed text, requirements and model, and returns the meta', async () => {
      const { extract, save, service } = setup();
      const requirements = validRequirements();
      extract.mockResolvedValue({
        requirements,
        droppedUngrounded: 2,
        model: 'test-model',
      });

      const out = await service.create(`  ${POSTING}  `);

      expect(extract).toHaveBeenCalledWith(`  ${POSTING}  `);
      expect(save).toHaveBeenCalledWith({
        rawText: POSTING.trim(),
        requirements,
        model: 'test-model',
      });
      expect(out).toEqual({
        id: ID,
        requirements,
        meta: {
          model: 'test-model',
          droppedUngrounded: 2,
          elapsedMs: expect.any(Number),
        },
      });
      expect(out.meta.elapsedMs).toBeGreaterThanOrEqual(0);
    });

    it('stores nothing when the extraction fails', async () => {
      const { extract, save, service } = setup();
      extract.mockRejectedValue(new LlmError('invalid_output', 'bad output'));

      await expect(service.create(POSTING)).rejects.toMatchObject({
        kind: 'invalid_output',
      });
      expect(save).not.toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('returns the job without its raw text', async () => {
      const { findOneBy, service } = setup();
      const requirements = validRequirements();
      findOneBy.mockResolvedValue({
        id: ID,
        rawText: POSTING,
        requirements,
        model: 'test-model',
        createdAt: new Date('2026-01-02T03:04:05Z'),
      });

      await expect(service.findOne(ID)).resolves.toEqual({
        id: ID,
        requirements,
        model: 'test-model',
        createdAt: new Date('2026-01-02T03:04:05Z'),
      });
      expect(findOneBy).toHaveBeenCalledWith({ id: ID });
    });

    it('throws NotFoundException for an unknown id', async () => {
      const { findOneBy, service } = setup();
      findOneBy.mockResolvedValue(null);

      await expect(service.findOne(ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('listRecent', () => {
    it('asks for the newest 20 jobs without the raw text and maps title and company', async () => {
      const { find, service } = setup();
      find.mockResolvedValue([
        {
          id: ID,
          requirements: validRequirements({
            title: 'Staff Engineer',
            company: 'Company A',
          }),
          createdAt: new Date('2026-01-02T03:04:05Z'),
        },
        {
          id: 'b2b6f2c1-6f0e-4a57-9a43-2f6d6a8d9c11',
          requirements: validRequirements({
            title: 'Backend Dev',
            company: null,
          }),
          createdAt: new Date('2026-01-01T03:04:05Z'),
        },
      ]);

      const out = await service.listRecent();

      expect(find).toHaveBeenCalledWith({
        select: { id: true, requirements: true, createdAt: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        take: 20,
      });
      expect(out).toEqual({
        jobs: [
          {
            id: ID,
            title: 'Staff Engineer',
            company: 'Company A',
            createdAt: new Date('2026-01-02T03:04:05Z'),
          },
          {
            id: 'b2b6f2c1-6f0e-4a57-9a43-2f6d6a8d9c11',
            title: 'Backend Dev',
            company: null,
            createdAt: new Date('2026-01-01T03:04:05Z'),
          },
        ],
      });
      expect(JSON.stringify(out)).not.toContain('rawText');
      expect(JSON.stringify(out)).not.toContain('NestJS');
    });

    it('returns an empty list when there are no jobs', async () => {
      const { find, service } = setup();
      find.mockResolvedValue([]);

      await expect(service.listRecent()).resolves.toEqual({ jobs: [] });
    });

    it('does not add a match key nor run the joined query without a candidate', async () => {
      const { find, query, service } = setup();
      find.mockResolvedValue([
        {
          id: ID,
          requirements: validRequirements({ title: 'Engineer', company: null }),
          createdAt: new Date('2026-01-02T03:04:05Z'),
        },
      ]);

      const out = await service.listRecent();

      expect(Object.keys(out.jobs[0]!)).toEqual([
        'id',
        'title',
        'company',
        'createdAt',
      ]);
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('listRecent with a candidate', () => {
    const CANDIDATE = 'c0ffee00-6f0e-4a57-9a43-2f6d6a8d9c99';
    const OTHER_JOB = 'b2b6f2c1-6f0e-4a57-9a43-2f6d6a8d9c11';

    it('runs ONE query that joins the latest match of that candidate, with the same limit and order', async () => {
      const { find, query, service } = setup();
      query.mockResolvedValue([]);

      await service.listRecent(CANDIDATE);

      expect(find).not.toHaveBeenCalled();
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0]!;
      expect(params).toEqual([CANDIDATE, 20]);
      expect(sql).toMatch(/LEFT JOIN LATERAL/);
      expect(sql).toMatch(/candidate_id = \$1/);
      expect(sql).toMatch(/ORDER BY created_at DESC, id DESC\s+LIMIT 1/);
      expect(sql).toMatch(
        /ORDER BY j\.created_at DESC, j\.id DESC\s+LIMIT \$2/,
      );
      expect(sql).not.toContain('raw_text');
      expect(sql).not.toContain(CANDIDATE);
    });

    it('maps each job with its match summary, or null when that candidate has none', async () => {
      const { query, service } = setup();
      query.mockResolvedValue([
        {
          id: ID,
          requirements: validRequirements({
            title: 'Staff Engineer',
            company: 'Company A',
          }),
          createdAt: new Date('2026-01-02T03:04:05Z'),
          summary: {
            covered: 3,
            partial: 1,
            missing: 0,
            scorePct: 87.5,
            recommendation: 'apply',
          },
        },
        {
          id: OTHER_JOB,
          requirements: validRequirements({
            title: 'Backend Dev',
            company: null,
          }),
          createdAt: new Date('2026-01-01T03:04:05Z'),
          summary: null,
        },
      ]);

      const out = await service.listRecent(CANDIDATE);

      expect(out).toEqual({
        jobs: [
          {
            id: ID,
            title: 'Staff Engineer',
            company: 'Company A',
            createdAt: new Date('2026-01-02T03:04:05Z'),
            match: { recommendation: 'apply', score: 87.5 },
          },
          {
            id: OTHER_JOB,
            title: 'Backend Dev',
            company: null,
            createdAt: new Date('2026-01-01T03:04:05Z'),
            match: null,
          },
        ],
      });
      expect(JSON.stringify(out)).not.toContain('covered');
    });

    it('keeps a null score (no requirements to score) and its recommendation', async () => {
      const { query, service } = setup();
      query.mockResolvedValue([
        {
          id: ID,
          requirements: validRequirements({ title: 'Engineer', company: null }),
          createdAt: new Date('2026-01-02T03:04:05Z'),
          summary: {
            covered: 0,
            partial: 0,
            missing: 0,
            scorePct: null,
            recommendation: 'skip',
          },
        },
      ]);

      const out = await service.listRecent(CANDIDATE);

      expect(out.jobs[0]).toMatchObject({
        match: { recommendation: 'skip', score: null },
      });
    });

    it('returns an empty list when there are no jobs', async () => {
      const { query, service } = setup();
      query.mockResolvedValue([]);

      await expect(service.listRecent(CANDIDATE)).resolves.toEqual({
        jobs: [],
      });
    });
  });
});
