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

export interface JobSummary {
  id: string;
  title: string;
  company: string | null;
  createdAt: Date;
}

/** How many jobs `GET /jobs` returns. */
export const RECENT_JOBS_LIMIT = 20;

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

  /**
   * The latest jobs, newest first, for the UI's "recent analyses" list. Only
   * id, title, company and date leave here: not the raw posting text.
   */
  async listRecent(): Promise<{ jobs: JobSummary[] }> {
    const rows = await this.jobs.find({
      select: { id: true, requirements: true, createdAt: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: RECENT_JOBS_LIMIT,
    });
    return {
      jobs: rows.map((job) => ({
        id: job.id,
        title: job.requirements.title,
        company: job.requirements.company,
        createdAt: job.createdAt,
      })),
    };
  }
}
