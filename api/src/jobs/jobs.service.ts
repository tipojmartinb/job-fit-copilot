import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JobExtractionService } from './job-extraction.service.js';
import type { JobRequirements } from './job-requirements.schema.js';
import { Job } from './job.entity.js';

export interface CreatedJob {
  id: string;
  requirements: JobRequirements;
  meta: { model: string; droppedUngrounded: number; elapsedMs: number };
}

export interface StoredJob {
  id: string;
  requirements: JobRequirements;
  model: string;
  createdAt: Date;
}

@Injectable()
export class JobsService {
  constructor(
    @Inject(JobExtractionService)
    private readonly extraction: JobExtractionService,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
  ) {}

  /** Extracts the requirements of a posting and stores the job. */
  async create(text: string): Promise<CreatedJob> {
    const started = performance.now();
    const { requirements, droppedUngrounded, model } =
      await this.extraction.extract(text);
    const saved = await this.jobs.save(
      this.jobs.create({ rawText: text.trim(), requirements, model }),
    );
    return {
      id: saved.id,
      requirements,
      meta: {
        model,
        droppedUngrounded,
        elapsedMs: Math.round(performance.now() - started),
      },
    };
  }

  /** Returns a stored job (without the raw posting text) or throws 404. */
  async findOne(id: string): Promise<StoredJob> {
    const job = await this.jobs.findOneBy({ id });
    if (job === null) {
      throw new NotFoundException(`Job ${id} not found`);
    }
    return {
      id: job.id,
      requirements: job.requirements,
      model: job.model,
      createdAt: job.createdAt,
    };
  }
}
