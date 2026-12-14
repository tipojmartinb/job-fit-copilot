'use client';

import { useId, type FormEvent } from 'react';
import type { Candidate } from '@/lib/schemas';
import {
  POSTING_MAX_CHARS,
  POSTING_MIN_CHARS,
  checkPosting,
} from '@/lib/validation';

export type CandidatesStatus = 'loading' | 'ready' | 'error';

interface JobFormProps {
  candidates: readonly Candidate[];
  candidatesStatus: CandidatesStatus;
  candidatesError: string | null;
  onReloadCandidates: () => void;
  candidateId: string;
  onCandidateChange: (id: string) => void;
  text: string;
  onTextChange: (text: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  running: boolean;
  /** The current step, announced to screen readers while running. */
  progress: string | null;
}

const fieldClass =
  'w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-base shadow-sm disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900';
const buttonClass =
  'rounded-md px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50';

export function JobForm({
  candidates,
  candidatesStatus,
  candidatesError,
  onReloadCandidates,
  candidateId,
  onCandidateChange,
  text,
  onTextChange,
  onSubmit,
  onCancel,
  running,
  progress,
}: JobFormProps) {
  const id = useId();
  const check = checkPosting(text);
  const showProblem = text !== '' && !check.valid;
  const counterId = `${id}-counter`;
  const problemId = `${id}-problem`;
  const canSubmit = check.valid && candidateId !== '' && !running;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div>
        {candidatesStatus === 'loading' ? (
          <p role="status" className="text-zinc-600 dark:text-zinc-400">
            Loading candidates…
          </p>
        ) : null}
        {candidatesStatus === 'error' ? (
          <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            <p>{candidatesError}</p>
            <button
              type="button"
              onClick={onReloadCandidates}
              className="mt-2 underline"
            >
              Reload candidates
            </button>
          </div>
        ) : null}
        {candidatesStatus === 'ready' && candidates.length === 0 ? (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            <p>
              No CV has been loaded yet. Load one with the CLI from the{' '}
              <code>api/</code> directory, then reload:
            </p>
            <pre className="mt-2 overflow-x-auto rounded bg-black/5 p-2 text-sm dark:bg-white/10">
              <code>
                npm run ingest:cv -- data/my-cv.txt --label me --redact
                &quot;Your Full Name&quot; --country AR --authorized AR
                --utc-offset-minutes -180
              </code>
            </pre>
            <button
              type="button"
              onClick={onReloadCandidates}
              className="mt-2 underline"
            >
              Reload candidates
            </button>
          </div>
        ) : null}
        {candidates.length > 0 ? (
          <>
            <label htmlFor={`${id}-candidate`} className="mb-1 block font-medium">
              Candidate
            </label>
            <select
              id={`${id}-candidate`}
              className={fieldClass}
              value={candidateId}
              disabled={running}
              onChange={(event) => onCandidateChange(event.target.value)}
            >
              {candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label} ({candidate.evidenceCount} evidence{' '}
                  {candidate.evidenceCount === 1 ? 'item' : 'items'})
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>

      <div>
        <label htmlFor={`${id}-text`} className="mb-1 block font-medium">
          Job posting
        </label>
        <textarea
          id={`${id}-text`}
          className={`${fieldClass} min-h-56 font-mono text-sm`}
          value={text}
          disabled={running}
          aria-invalid={showProblem}
          aria-describedby={
            showProblem ? `${counterId} ${problemId}` : counterId
          }
          onChange={(event) => onTextChange(event.target.value)}
          placeholder="Paste the full text of the job posting here"
        />
        <p
          id={counterId}
          className="mt-1 text-sm tabular-nums text-zinc-600 dark:text-zinc-400"
        >
          {check.length} / {POSTING_MAX_CHARS} characters (minimum{' '}
          {POSTING_MIN_CHARS})
        </p>
        {showProblem ? (
          <p
            id={problemId}
            className="mt-1 text-sm text-red-800 dark:text-red-300"
          >
            {check.message}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSubmit}
          className={`${buttonClass} bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900`}
        >
          {running ? 'Analyzing…' : 'Analyze'}
        </button>
        {running ? (
          <button
            type="button"
            onClick={onCancel}
            className={`${buttonClass} border border-zinc-400 dark:border-zinc-600`}
          >
            Cancel
          </button>
        ) : null}
        <div role="status" aria-live="polite" className="text-sm text-zinc-700 dark:text-zinc-300">
          {running && progress !== null ? progress : null}
        </div>
      </div>
    </form>
  );
}
