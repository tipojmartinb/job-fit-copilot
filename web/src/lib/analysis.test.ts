import {
  CANDIDATE_ID,
  JOB_ID,
  makeMatch,
  makeStoredJob,
} from '@/test/fixtures';
import {
  AnalysisFailure,
  STEP_LABELS,
  analyzePosting,
  loadStoredAnalysis,
} from './analysis';
import { ApiError, type ApiClient } from './api';

const TEXT = 'a job posting '.repeat(30);

function fakeClient(overrides: Partial<ApiClient> = {}) {
  const job = makeStoredJob();
  const client = {
    baseUrl: 'http://api.test',
    listCandidates: vi.fn(),
    listJobs: vi.fn(),
    createJob: vi.fn(async () => ({
      id: JOB_ID,
      requirements: job.requirements,
      meta: { model: 'm', droppedUngrounded: 0, elapsedMs: 1 },
    })),
    getJob: vi.fn(async () => job),
    createMatch: vi.fn(async () => makeMatch()),
    getMatch: vi.fn(async () => makeMatch()),
    ...overrides,
  } satisfies ApiClient;
  return client;
}

describe('step labels', () => {
  it('uses the wording shown to the user', () => {
    expect(STEP_LABELS).toEqual({
      extracting: 'Extracting requirements…',
      matching: 'Matching against your CV…',
    });
  });
});

describe('analyzePosting', () => {
  it('extracts then matches, reporting each step in order', async () => {
    const client = fakeClient();
    const steps: string[] = [];
    const controller = new AbortController();

    const result = await analyzePosting(client, {
      text: TEXT,
      candidateId: CANDIDATE_ID,
      signal: controller.signal,
      onStep: (step) => steps.push(step),
    });

    expect(steps).toEqual(['extracting', 'matching']);
    expect(client.createJob).toHaveBeenCalledWith(TEXT, controller.signal);
    expect(client.createMatch).toHaveBeenCalledWith(
      JOB_ID,
      CANDIDATE_ID,
      controller.signal,
    );
    expect(result.job.id).toBe(JOB_ID);
    expect(result.job.requirements.title).toBe('Senior Backend Engineer');
    expect(result.match).toEqual(makeMatch());
  });

  it('fails at the extracting step without trying to match', async () => {
    const error = new ApiError('rate_limited', 'Gemini rate limit reached. Wait a minute and retry.');
    const client = fakeClient({ createJob: vi.fn(async () => { throw error; }) });
    const steps: string[] = [];

    const failure = await analyzePosting(client, {
      text: TEXT,
      candidateId: CANDIDATE_ID,
      onStep: (step) => steps.push(step),
    }).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(AnalysisFailure);
    expect((failure as AnalysisFailure).step).toBe('extracting');
    expect((failure as AnalysisFailure).jobId).toBeNull();
    expect((failure as AnalysisFailure).error).toBe(error);
    expect(steps).toEqual(['extracting']);
    expect(client.createMatch).not.toHaveBeenCalled();
  });

  it('keeps the job id when the match step fails, so only the match can be retried', async () => {
    const error = new ApiError('llm_error', 'The language model could not complete the request (unavailable).', { llmKind: 'unavailable' });
    const client = fakeClient({ createMatch: vi.fn(async () => { throw error; }) });

    const failure = await analyzePosting(client, {
      text: TEXT,
      candidateId: CANDIDATE_ID,
    }).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(AnalysisFailure);
    expect((failure as AnalysisFailure).step).toBe('matching');
    expect((failure as AnalysisFailure).jobId).toBe(JOB_ID);
    expect((failure as AnalysisFailure).job?.requirements.title).toBe(
      'Senior Backend Engineer',
    );
    expect((failure as AnalysisFailure).error).toBe(error);
    expect((failure as AnalysisFailure).message).toBe(error.message);
  });

  it('wraps an unexpected non-API error as a failure too', async () => {
    const client = fakeClient({ createJob: vi.fn(async () => { throw new Error('boom'); }) });

    const failure = await analyzePosting(client, { text: TEXT, candidateId: CANDIDATE_ID })
      .catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(AnalysisFailure);
    expect((failure as AnalysisFailure).error.kind).toBe('server');
  });
});

describe('loadStoredAnalysis', () => {
  it('loads the job and its latest stored match', async () => {
    const client = fakeClient();

    const result = await loadStoredAnalysis(client, JOB_ID, CANDIDATE_ID);

    expect(client.getJob).toHaveBeenCalledWith(JOB_ID, undefined);
    expect(client.getMatch).toHaveBeenCalledWith(JOB_ID, CANDIDATE_ID, undefined);
    expect(result.job.id).toBe(JOB_ID);
    expect(result.match).toEqual(makeMatch());
  });

  it('returns a null match when none is stored (404)', async () => {
    const client = fakeClient({
      getMatch: vi.fn(async () => {
        throw new ApiError('not_found', 'Not found.', { status: 404 });
      }),
    });

    const result = await loadStoredAnalysis(client, JOB_ID, CANDIDATE_ID);

    expect(result.job.id).toBe(JOB_ID);
    expect(result.match).toBeNull();
  });

  it('propagates any other error', async () => {
    const error = new ApiError('network', 'API not reachable at http://api.test.');
    const client = fakeClient({ getMatch: vi.fn(async () => { throw error; }) });

    await expect(loadStoredAnalysis(client, JOB_ID, CANDIDATE_ID)).rejects.toBe(error);
  });

  it('propagates a job that does not exist', async () => {
    const error = new ApiError('not_found', 'Not found.', { status: 404 });
    const client = fakeClient({ getJob: vi.fn(async () => { throw error; }) });

    await expect(loadStoredAnalysis(client, JOB_ID, CANDIDATE_ID)).rejects.toBe(error);
    expect(client.getMatch).not.toHaveBeenCalled();
  });
});
