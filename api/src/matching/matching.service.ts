import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import type {
  JobRequirement,
  JobRequirements,
} from '../jobs/job-requirements.schema.js';
import { JobsService } from '../jobs/jobs.service.js';
import { LlmError } from '../llm/llm.error.js';
import { LlmService } from '../llm/llm.service.js';
import { redact } from '../profile/pii-redactor.js';
import { ProfileService } from '../profile/profile.service.js';
import { EMBEDDING_DIMENSIONS } from '../profile/evidence.entity.js';
import { computeFlags, type Flag } from './flags.js';
import {
  buildJudgmentPrompt,
  buildJudgmentSchema,
  groundJudgments,
  type EvidenceHit,
  type JudgmentRequirement,
} from './judgment.js';
import { Match } from './match.entity.js';
import {
  recommend,
  scoreVerdicts,
  type Recommendation,
  type Verdict,
} from './scoring.js';

/** Evidence rows retrieved per requirement. */
export const EVIDENCE_PER_REQUIREMENT = 3;

export interface MatchedRequirement {
  index: number;
  name: string;
  category: JobRequirement['category'];
  importance: JobRequirement['importance'];
  minYears: number | null;
  verdict: Verdict;
  rationale: string;
  /** Ids of the evidence the verdict relies on; always a subset of `evidence`. */
  citedEvidenceIds: string[];
  /** The retrieved evidence, closest first. */
  evidence: EvidenceHit[];
}

/** What is stored in `matches.result` (everything but the row id). */
export type StoredMatchResult = {
  jobId: string;
  candidateId: string;
  flags: Flag[];
  requirements: MatchedRequirement[];
  summary: {
    covered: number;
    partial: number;
    missing: number;
    scorePct: number | null;
    recommendation: Recommendation;
  };
  meta: { model: string; elapsedMs: number; downgradedUngrounded: number };
};

export type MatchResult = { matchId: string } & StoredMatchResult;

/**
 * One retrieval query per requirement: name, category and years, then the
 * posting's quote. It comes from a public posting, but it goes through the
 * redactor like every other query for consistency (ADR-020).
 */
export function buildRetrievalQuery(requirement: JobRequirement): string {
  const years =
    requirement.minYears === null ? '' : ` ${requirement.minYears}+ years`;
  return redact(
    `${requirement.name} (${requirement.category})${years}\n${requirement.quote}`,
  ).text;
}

@Injectable()
export class MatchingService {
  constructor(
    @Inject(LlmService) private readonly llm: LlmService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(ProfileService) private readonly profile: ProfileService,
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
    @InjectRepository(Match) private readonly matches: Repository<Match>,
  ) {}

  /**
   * Matches a job against a candidate and stores the result (ADR-021). Flags
   * and the score are deterministic; the LLM only judges, in ONE batched call,
   * the evidence retrieved for each requirement with ONE embedding call.
   * 404 (job or candidate) happens before any LLM call; nothing is stored when
   * an LLM call fails.
   */
  async match(jobId: string, candidateId: string): Promise<MatchResult> {
    const started = performance.now();
    const job = await this.jobs.findOne(jobId);
    const candidate = await this.profile.getProfile(candidateId);
    const flags = computeFlags(job.requirements, candidate);

    const { requirements, downgradedUngrounded } = await this.judge(
      candidateId,
      job.requirements.requirements,
    );
    const score = scoreVerdicts(requirements);
    const stored: StoredMatchResult = {
      jobId,
      candidateId,
      flags,
      requirements,
      summary: {
        covered: score.covered,
        partial: score.partial,
        missing: score.missing,
        scorePct: score.scorePct,
        recommendation: recommend(score.scorePct, flags),
      },
      meta: {
        model: this.config.get('GEMINI_MODEL', { infer: true }),
        elapsedMs: Math.round(performance.now() - started),
        downgradedUngrounded,
      },
    };
    const saved = await this.matches.save(
      this.matches.create({ jobId, candidateId, result: stored }),
    );
    return { matchId: saved.id, ...stored };
  }

  /** The latest stored match; reads only, no LLM call (ADR-023). */
  async findLatest(jobId: string, candidateId: string): Promise<MatchResult> {
    const row = await this.matches.findOne({
      where: { jobId, candidateId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    if (row === null) {
      throw new NotFoundException(
        `No match stored for job ${jobId} and candidate ${candidateId}`,
      );
    }
    return { matchId: row.id, ...(row.result as StoredMatchResult) };
  }

  private async judge(
    candidateId: string,
    requirements: JobRequirements['requirements'],
  ): Promise<{
    requirements: MatchedRequirement[];
    downgradedUngrounded: number;
  }> {
    if (requirements.length === 0) {
      return { requirements: [], downgradedUngrounded: 0 };
    }
    const vectors = await this.llm.embed(
      requirements.map(buildRetrievalQuery),
      { taskType: 'RETRIEVAL_QUERY' },
    );
    const wrong =
      vectors.length !== requirements.length
        ? `${vectors.length} vectors for ${requirements.length} queries`
        : vectors.find((vector) => vector.length !== EMBEDDING_DIMENSIONS) !==
            undefined
          ? `a vector size different from ${EMBEDDING_DIMENSIONS}`
          : null;
    if (wrong !== null) {
      throw new LlmError('invalid_output', `Embedding mismatch: ${wrong}`);
    }

    const retrieved: JudgmentRequirement[] = [];
    for (const [index, requirement] of requirements.entries()) {
      retrieved.push({
        index,
        name: requirement.name,
        category: requirement.category,
        importance: requirement.importance,
        minYears: requirement.minYears,
        quote: requirement.quote,
        evidence: await this.profile.searchByVector(
          candidateId,
          vectors[index]!,
          EVIDENCE_PER_REQUIREMENT,
        ),
      });
    }

    const answer = await this.llm.generateJson(
      buildJudgmentPrompt(retrieved),
      buildJudgmentSchema(retrieved.length),
    );
    const { items, downgradedUngrounded } = groundJudgments(
      answer.judgments,
      retrieved.map((r) => r.evidence.map((hit) => hit.id)),
    );
    return {
      requirements: retrieved.map(({ evidence, ...rest }, index) => ({
        index,
        name: rest.name,
        category: rest.category,
        importance: rest.importance,
        minYears: rest.minYears,
        verdict: items[index]!.verdict,
        rationale: items[index]!.rationale,
        citedEvidenceIds: items[index]!.citedEvidenceIds,
        evidence,
      })),
      downgradedUngrounded,
    };
  }
}
