'use client';

import Link from 'next/link';
import { useId, type FormEvent } from 'react';
import type { Candidate } from '@/lib/schemas';
import {
  POSTING_MAX_CHARS,
  POSTING_MIN_CHARS,
  checkPosting,
} from '@/lib/validation';
import { ClearButton } from './ClearButton';
import { Spinner } from './Spinner';
import {
  card,
  field,
  fieldLabel,
  muted,
  primaryButton,
  secondaryButton,
  textLink,
  tone,
} from './ui';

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
    <form onSubmit={handleSubmit} className={`space-y-6 p-5 sm:p-8 ${card}`} noValidate>
      <div>
        {candidatesStatus === 'loading' ? (
          <p role="status" className={`flex items-center gap-2 ${muted}`}>
            <Spinner />
            Loading candidates…
          </p>
        ) : null}
        {candidatesStatus === 'error' ? (
          <div
            role="alert"
            className={`rounded-2xl border p-4 ${tone.red}`}
          >
            <p>{candidatesError}</p>
            <button
              type="button"
              onClick={onReloadCandidates}
              className={`mt-3 ${secondaryButton}`}
            >
              Reload candidates
            </button>
          </div>
        ) : null}
        {candidatesStatus === 'ready' && candidates.length === 0 ? (
          <div className={`rounded-2xl border p-4 ${tone.amber}`}>
            <p>
              No CV has been loaded yet. Load one with the CLI from the{' '}
              <code>api/</code> directory, then reload:
            </p>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-black/10 p-3 text-sm dark:bg-black/30">
              <code>
                npm run ingest:cv -- data/my-cv.txt --label me --redact
                &quot;Your Full Name&quot; --country AR --authorized AR
                --utc-offset-minutes -180
              </code>
            </pre>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <button
                type="button"
                onClick={onReloadCandidates}
                className={secondaryButton}
              >
                Reload candidates
              </button>
              <Link href="/profile" className={textLink}>
                Or load your CV on the Profile page
              </Link>
            </div>
          </div>
        ) : null}
        {candidates.length > 0 ? (
          <>
            <label htmlFor={`${id}-candidate`} className={fieldLabel}>
              Candidate
            </label>
            <div className="relative">
              <select
                id={`${id}-candidate`}
                className={`${field} min-h-11 appearance-none pr-11`}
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
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-violet-700 dark:text-violet-300"
              >
                <path
                  d="M5 7.5l5 5 5-5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </>
        ) : null}
      </div>

      <div>
        <div className="mb-1.5 flex items-end justify-between gap-4">
          <label htmlFor={`${id}-text`} className="text-sm font-medium text-zinc-800 dark:text-zinc-100">
            Job posting
          </label>
          {text !== '' ? (
            <ClearButton
              field="job posting"
              onClear={() => onTextChange('')}
              disabled={running}
            />
          ) : null}
        </div>
        <textarea
          id={`${id}-text`}
          className={`${field} min-h-64 resize-y font-sans leading-relaxed`}
          value={text}
          disabled={running}
          aria-invalid={showProblem}
          aria-describedby={
            showProblem ? `${counterId} ${problemId}` : counterId
          }
          onChange={(event) => onTextChange(event.target.value)}
          placeholder="Paste the full text of the job posting here"
        />
        <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-sm">
          {showProblem ? (
            <p
              id={problemId}
              className="flex items-start gap-1.5 font-medium text-red-800 dark:text-red-200"
            >
              <span aria-hidden="true">▲</span>
              <span>{check.message}</span>
            </p>
          ) : null}
          <p
            id={counterId}
            className={`ml-auto tabular-nums ${
              showProblem ? 'font-medium text-red-800 dark:text-red-200' : muted
            }`}
          >
            {check.length} / {POSTING_MAX_CHARS} characters (minimum{' '}
            {POSTING_MIN_CHARS})
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSubmit}
          className={`${primaryButton} w-full sm:w-auto`}
        >
          {running ? <Spinner className="size-5" /> : null}
          {running ? 'Analyzing…' : 'Analyze'}
        </button>
        {running ? (
          <button
            type="button"
            onClick={onCancel}
            className={`${secondaryButton} min-h-11 w-full sm:w-auto`}
          >
            Cancel
          </button>
        ) : null}
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-violet-900 dark:text-violet-100"
        >
          {running && progress !== null ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-violet-100 px-4 py-1.5 font-medium dark:bg-violet-400/20">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-violet-600 motion-safe:animate-pulse dark:bg-violet-300"
              />
              {progress}
            </span>
          ) : null}
        </div>
      </div>
    </form>
  );
}
