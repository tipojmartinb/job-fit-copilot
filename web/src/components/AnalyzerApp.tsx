'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnalysisFailure,
  STEP_LABELS,
  analyzePosting,
  loadStoredAnalysis,
  matchStoredJob,
  type JobView,
} from '@/lib/analysis';
import { ApiError, api, type ApiClient } from '@/lib/api';
import type { Candidate, JobSummary, MatchResult } from '@/lib/schemas';
import { ErrorNotice } from './ErrorNotice';
import { JobForm, type CandidatesStatus } from './JobForm';
import { RecentJobs, type RecentJobsStatus } from './RecentJobs';
import { ResultView } from './ResultView';
import { AppHeader } from './AppHeader';
import { secondaryButton, sectionHeading, tone } from './ui';

interface ShownError {
  message: string;
  details: readonly string[];
  /** A stored job whose match can be retried without extracting again. */
  retryJob: JobView | null;
}

interface ShownResult {
  job: JobView;
  match: MatchResult | null;
}

function toShownError(error: unknown, retryJob: JobView | null): ShownError {
  const apiError =
    error instanceof ApiError
      ? error
      : new ApiError('server', 'Something unexpected went wrong.');
  return { message: apiError.message, details: apiError.details, retryJob };
}

export function AnalyzerApp({ client = api }: { client?: ApiClient }) {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidatesStatus, setCandidatesStatus] =
    useState<CandidatesStatus>('loading');
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [candidateId, setCandidateId] = useState('');

  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [jobsStatus, setJobsStatus] = useState<RecentJobsStatus>('loading');
  const [jobsError, setJobsError] = useState<string | null>(null);

  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<ShownError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<ShownResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Promise chains (not async/await) so the state updates run in callbacks.
  const loadCandidates = useCallback(
    (signal?: AbortSignal): Promise<void> =>
      client.listCandidates(signal).then(
        ({ candidates: list }) => {
          setCandidates(list);
          setCandidateId((current) =>
            list.some((candidate) => candidate.id === current)
              ? current
              : (list[0]?.id ?? ''),
          );
          setCandidatesError(null);
          setCandidatesStatus('ready');
        },
        (failure: unknown) => {
          if (failure instanceof ApiError && failure.kind === 'aborted') return;
          setCandidatesError(toShownError(failure, null).message);
          setCandidatesStatus('error');
        },
      ),
    [client],
  );

  // Responses of older list requests must never overwrite newer ones (for
  // example after switching candidate while a request is still in flight).
  const jobsRequest = useRef(0);

  const loadJobs = useCallback(
    (forCandidate: string, signal?: AbortSignal): Promise<void> => {
      const request = ++jobsRequest.current;
      return client
        .listJobs(signal, forCandidate === '' ? undefined : forCandidate)
        .then(
          ({ jobs: list }) => {
            if (request !== jobsRequest.current) return;
            setJobs(list);
            setJobsError(null);
            setJobsStatus('ready');
          },
          (failure: unknown) => {
            if (request !== jobsRequest.current) return;
            if (failure instanceof ApiError && failure.kind === 'aborted') return;
            setJobsError(toShownError(failure, null).message);
            setJobsStatus('error');
          },
        );
    },
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCandidates(controller.signal);
    return () => controller.abort();
  }, [loadCandidates]);

  // The list shows the chosen candidate's result on each job, so it is loaded
  // once the candidates are known (one request, not two) and again whenever
  // the candidate changes.
  useEffect(() => {
    if (candidatesStatus === 'loading') return;
    const controller = new AbortController();
    void loadJobs(candidateId, controller.signal);
    return () => controller.abort();
  }, [loadJobs, candidateId, candidatesStatus]);

  /** Runs `work` as the one active operation, cancellable and announced. */
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work(controller.signal);
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  }

  function showFailure(failure: unknown) {
    const retryJob = failure instanceof AnalysisFailure ? failure.job : null;
    const apiError = failure instanceof AnalysisFailure ? failure.error : failure;
    if (apiError instanceof ApiError && apiError.kind === 'aborted') {
      setNotice(
        retryJob === null
          ? 'Analysis cancelled.'
          : 'Analysis cancelled. The posting was already extracted and stored: you can run the match again.',
      );
      if (retryJob !== null) setError(toShownError(apiError, retryJob));
      return;
    }
    setError(toShownError(apiError, retryJob));
  }

  async function handleSubmit() {
    setResult(null);
    await run(async (signal) => {
      try {
        const analysis = await analyzePosting(client, {
          text,
          candidateId,
          signal,
          onStep: (step) => setProgress(STEP_LABELS[step]),
        });
        setResult(analysis);
        void loadJobs(candidateId);
      } catch (failure) {
        showFailure(failure);
        if (failure instanceof AnalysisFailure && failure.job !== null) {
          void loadJobs(candidateId);
        }
      }
    });
  }

  async function handleSelectJob(jobId: string) {
    if (jobId === result?.job.id) {
      // Clicking the open analysis again hides it, without another request.
      setResult(null);
      return;
    }
    if (candidateId === '') {
      setError({
        message: 'Select a candidate first to see a stored match.',
        details: [],
        retryJob: null,
      });
      return;
    }
    setResult(null);
    await run(async (signal) => {
      setProgress('Loading the stored analysis…');
      try {
        setResult(await loadStoredAnalysis(client, jobId, candidateId, signal));
      } catch (failure) {
        showFailure(failure);
      }
    });
  }

  async function handleRunMatch(job: JobView) {
    await run(async (signal) => {
      try {
        const match = await matchStoredJob(client, {
          job,
          candidateId,
          signal,
          onStep: (step) => setProgress(STEP_LABELS[step]),
        });
        setResult({ job, match });
        setError(null);
      } catch (failure) {
        showFailure(failure);
      }
    });
  }

  const selectedJobId = result?.job.id ?? null;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-10 px-4 py-8 sm:space-y-12 sm:px-6 sm:py-14">
      <AppHeader
        current="analyze"
        title="Job Fit Copilot"
        description="Paste a job posting to see how well your CV covers it, with the evidence behind every verdict."
      />

      <section aria-labelledby="new-heading">
        <h2 id="new-heading" className={`mb-4 ${sectionHeading}`}>
          New analysis
        </h2>
        <JobForm
          candidates={candidates}
          candidatesStatus={candidatesStatus}
          candidatesError={candidatesError}
          onReloadCandidates={() => {
            setCandidatesStatus('loading');
            void loadCandidates();
          }}
          candidateId={candidateId}
          onCandidateChange={setCandidateId}
          text={text}
          onTextChange={setText}
          onSubmit={() => void handleSubmit()}
          onCancel={() => abortRef.current?.abort()}
          running={busy}
          progress={progress}
        />
      </section>

      {notice !== null ? (
        <p
          role="status"
          className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${tone.violet}`}
        >
          <span aria-hidden="true">ℹ</span>
          <span>{notice}</span>
        </p>
      ) : null}
      {error !== null ? (
        <ErrorNotice message={error.message} details={error.details}>
          {error.retryJob !== null ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunMatch(error.retryJob!)}
              className={`mt-3 ${secondaryButton}`}
            >
              Retry the match
            </button>
          ) : null}
        </ErrorNotice>
      ) : null}

      {result !== null ? (
        <ResultView
          job={result.job}
          match={result.match}
          onRunMatch={() => void handleRunMatch(result.job)}
          onClose={() => setResult(null)}
          disabled={busy}
        />
      ) : null}

      <RecentJobs
        jobs={jobs}
        status={jobsStatus}
        error={jobsError}
        selectedJobId={selectedJobId}
        onSelect={(jobId) => void handleSelectJob(jobId)}
        onRefresh={() => {
          setJobsStatus('loading');
          void loadJobs(candidateId);
        }}
        disabled={busy}
      />
    </div>
  );
}
