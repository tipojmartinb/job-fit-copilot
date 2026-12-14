import { ApiError, type ApiClient } from './api';
import type { JobRequirements, MatchResult } from './schemas';

export type AnalysisStep = 'extracting' | 'matching';

export const STEP_LABELS: Record<AnalysisStep, string> = {
  extracting: 'Extracting requirements…',
  matching: 'Matching against your CV…',
};

/** What the results view needs to know about the analyzed job. */
export interface JobView {
  id: string;
  requirements: JobRequirements;
}

export interface Analysis {
  job: JobView;
  match: MatchResult;
}

/**
 * A failed analysis: which step failed and, when the job was already stored
 * (the match step failed), the job, so the UI can retry only the match.
 */
export class AnalysisFailure extends Error {
  readonly step: AnalysisStep;
  readonly job: JobView | null;
  readonly error: ApiError;

  constructor(step: AnalysisStep, job: JobView | null, error: ApiError) {
    super(error.message);
    this.name = 'AnalysisFailure';
    this.step = step;
    this.job = job;
    this.error = error;
  }

  get jobId(): string | null {
    return this.job?.id ?? null;
  }
}

function toApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError('server', 'Something unexpected went wrong.');
}

interface AnalyzeOptions {
  text: string;
  candidateId: string;
  signal?: AbortSignal;
  onStep?: (step: AnalysisStep) => void;
}

/** The UI flow: `POST /jobs`, then `POST /jobs/:id/match`. */
export async function analyzePosting(
  client: ApiClient,
  { text, candidateId, signal, onStep }: AnalyzeOptions,
): Promise<Analysis> {
  onStep?.('extracting');
  let created;
  try {
    created = await client.createJob(text, signal);
  } catch (error) {
    throw new AnalysisFailure('extracting', null, toApiError(error));
  }
  const job: JobView = { id: created.id, requirements: created.requirements };
  const match = await matchStep(client, job, candidateId, signal, onStep);
  return { job, match };
}

/** Runs only the match for a job that is already stored. */
export async function matchStoredJob(
  client: ApiClient,
  options: {
    job: JobView;
    candidateId: string;
    signal?: AbortSignal;
    onStep?: (step: AnalysisStep) => void;
  },
): Promise<MatchResult> {
  return matchStep(
    client,
    options.job,
    options.candidateId,
    options.signal,
    options.onStep,
  );
}

async function matchStep(
  client: ApiClient,
  job: JobView,
  candidateId: string,
  signal: AbortSignal | undefined,
  onStep: ((step: AnalysisStep) => void) | undefined,
): Promise<MatchResult> {
  onStep?.('matching');
  try {
    return await client.createMatch(job.id, candidateId, signal);
  } catch (error) {
    throw new AnalysisFailure('matching', job, toApiError(error));
  }
}

/**
 * Loads a stored job and the latest stored match for a candidate. `match` is
 * null when none is stored (404): the UI then offers to run it.
 */
export async function loadStoredAnalysis(
  client: ApiClient,
  jobId: string,
  candidateId: string,
  signal?: AbortSignal,
): Promise<{ job: JobView; match: MatchResult | null }> {
  const stored = await client.getJob(jobId, signal);
  const job: JobView = { id: stored.id, requirements: stored.requirements };
  try {
    return { job, match: await client.getMatch(jobId, candidateId, signal) };
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'not_found') {
      return { job, match: null };
    }
    throw error;
  }
}
