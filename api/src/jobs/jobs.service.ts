import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JobExtractionService } from './job-extraction.service.js';
import type { JobRequirements } from './job-requirements.schema.js';
import type { Recommendation } from '../matching/scoring.js';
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

/**
 * The latest stored match of one candidate for a job, as the list shows it.
 * `score` is `matches.result.summary.scorePct` (0-100, one decimal; `null`
 * when the job had no requirements to score) and `recommendation` the stored
 * one, exactly as `GET /jobs/:jobId/match` returns them.
 */
export interface JobMatchSummary {
  recommendation: Recommendation;
  score: number | null;
}

export interface JobSummary {
  id: string;
  title: string;
  company: string | null;
  createdAt: Date;
  /** Only present when the list was asked for a candidate; `null`: no match. */
  match?: JobMatchSummary | null;
}

/**
 * Recent jobs with the latest match of ONE candidate (ADR-029). The lateral
 * subquery applies the "latest match" rule of `MatchingService.findLatest`
 * (`created_at DESC, id DESC`, served by IDX_matches_job_candidate_created).
 * It is raw SQL on the `matches` table because `MatchingModule` imports
 * `JobsModule`: depending on the matching service would be circular. The
 * posting text is not selected; the candidate and the limit are parameters.
 */
const RECENT_JOBS_WITH_MATCH_SQL = `
  SELECT j.id, j.requirements, j.created_at AS "createdAt", m.summary
  FROM jobs j
  LEFT JOIN LATERAL (
    SELECT result -> 'summary' AS summary
    FROM matches
    WHERE job_id = j.id AND candidate_id = $1
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) m ON true
  ORDER BY j.created_at DESC, j.id DESC
  LIMIT $2`;

interface JobWithMatchRow {
  id: string;
  requirements: JobRequirements;
  createdAt: Date;
  summary: { recommendation: Recommendation; scorePct: number | null } | null;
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
   * id, title, company and date leave here: not the raw posting text. With a
   * `candidateId` every job also carries `match`: that candidate's latest
   * stored match summary, or `null` (also for an unknown candidate). Without
   * it the shape is unchanged (no `match` key).
   */
  async listRecent(candidateId?: string): Promise<{ jobs: JobSummary[] }> {
    if (candidateId !== undefined) {
      const found = (await this.jobs.query(RECENT_JOBS_WITH_MATCH_SQL, [
        candidateId,
        RECENT_JOBS_LIMIT,
      ])) as JobWithMatchRow[];
      return {
        jobs: found.map((job) => ({
          id: job.id,
          title: job.requirements.title,
          company: job.requirements.company,
          createdAt: job.createdAt,
          match:
            job.summary === null
              ? null
              : {
                  recommendation: job.summary.recommendation,
                  score: job.summary.scorePct,
                },
        })),
      };
    }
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
