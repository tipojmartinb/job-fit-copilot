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
  const repo = {
    create: (value: Partial<Job>) => value,
    save,
    findOneBy,
  } as unknown as Repository<Job>;
  const service = new JobsService(
    { extract } as unknown as JobExtractionService,
    repo,
  );
  return { extract, save, findOneBy, service };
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
});
