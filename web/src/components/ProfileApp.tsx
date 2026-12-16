'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ApiError, api, type ProfileClient } from '@/lib/api';
import {
  CvImportError,
  importCvFile,
  type CvExtractors,
} from '@/lib/cv-import';
import {
  buildCvRequest,
  checkCountry,
  checkCvText,
  checkLabel,
  reviewKey,
  type ProfileFormValues,
} from '@/lib/profile-form';
import type { Candidate, CvPreview } from '@/lib/schemas';
import { AppHeader } from './AppHeader';
import { CvHowTo } from './CvHowTo';
import { CvInput, type FileImportState } from './CvInput';
import { ErrorNotice } from './ErrorNotice';
import { ProfileSettings } from './ProfileSettings';
import { ReviewPanel } from './ReviewPanel';
import { Spinner } from './Spinner';
import { StoredProfiles, type CandidatesStatus } from './StoredProfiles';
import {
  card,
  muted,
  primaryButton,
  secondaryButton,
  sectionHeading,
  textLink,
  tone,
} from './ui';

interface ShownError {
  message: string;
  details: readonly string[];
}

/** The preview the user reviewed, and the form state (key) it covers. */
interface Review {
  key: string;
  preview: CvPreview;
}

function toShownError(failure: unknown): ShownError {
  const apiError =
    failure instanceof ApiError
      ? failure
      : new ApiError('server', 'Something unexpected went wrong.');
  return { message: apiError.message, details: apiError.details };
}

function isAborted(failure: unknown): boolean {
  return failure instanceof ApiError && failure.kind === 'aborted';
}

interface ProfileAppProps {
  client?: ProfileClient;
  /** Injectable for tests; defaults to the lazily loaded PDF and DOCX libraries. */
  extractors?: CvExtractors;
}

export function ProfileApp({ client = api, extractors }: ProfileAppProps) {
  const reviewHeadingId = useId();

  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidatesStatus, setCandidatesStatus] =
    useState<CandidatesStatus>('loading');
  const [candidatesError, setCandidatesError] = useState<string | null>(null);

  const [text, setText] = useState('');
  const [label, setLabel] = useState('');
  const [terms, setTerms] = useState<string[]>([]);
  const [country, setCountry] = useState('');
  const [authorized, setAuthorized] = useState<string[]>([]);
  const [utcOffset, setUtcOffset] = useState('');

  const [importState, setImportState] = useState<FileImportState>({
    kind: 'idle',
  });
  const importToken = useRef(0);

  const [review, setReview] = useState<Review | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<ShownError | null>(null);
  const reviewAbort = useRef<AbortController | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<ShownError | null>(null);
  const [saved, setSaved] = useState<{ label: string; chunks: number } | null>(
    null,
  );
  const saveAbort = useRef<AbortController | null>(null);

  const values: ProfileFormValues = {
    label,
    text,
    terms,
    country,
    authorized,
    utcOffset,
  };
  const currentKey = reviewKey(values);
  const reviewed = review !== null && review.key === currentKey;
  const reviewOutdated = review !== null && review.key !== currentKey;

  const labelCheck = checkLabel(label);
  const textCheck = checkCvText(text);
  const countryCheck = checkCountry(country);
  const formValid = labelCheck.valid && textCheck.valid && countryCheck.valid;
  const trimmedLabel = label.trim();
  const existing = candidates.find((c) => c.label === trimmedLabel) ?? null;
  const justSaved = saved !== null && saved.label === trimmedLabel;

  const loadCandidates = useCallback(
    (signal?: AbortSignal): Promise<void> =>
      client.listCandidates(signal).then(
        ({ candidates: list }) => {
          setCandidates(list);
          setCandidatesError(null);
          setCandidatesStatus('ready');
        },
        (failure: unknown) => {
          if (isAborted(failure)) return;
          setCandidatesError(toShownError(failure).message);
          setCandidatesStatus('error');
        },
      ),
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCandidates(controller.signal);
    return () => controller.abort();
  }, [loadCandidates]);

  // Cancel in-flight review and save requests when the page goes away.
  useEffect(
    () => () => {
      reviewAbort.current?.abort();
      saveAbort.current?.abort();
    },
    [],
  );

  /** Any edit makes the last "saved" message stale. */
  function edited<T>(setter: (value: T) => void) {
    return (value: T) => {
      setSaved(null);
      setter(value);
    };
  }

  function handleFile(file: File) {
    const token = ++importToken.current;
    setImportState({ kind: 'reading', fileName: file.name });
    importCvFile(file, extractors).then(
      (imported) => {
        if (token !== importToken.current) return;
        setText(imported);
        setSaved(null);
        setImportState({
          kind: 'done',
          fileName: file.name,
          characters: imported.length,
        });
      },
      (failure: unknown) => {
        if (token !== importToken.current) return;
        setImportState({
          kind: 'error',
          message:
            failure instanceof CvImportError
              ? failure.message
              : 'This file could not be read. Paste the text instead.',
        });
      },
    );
  }

  function handleReview() {
    reviewAbort.current?.abort();
    const controller = new AbortController();
    reviewAbort.current = controller;
    const key = currentKey;
    setReviewing(true);
    setReviewError(null);
    setSaveError(null);
    setSaved(null);
    client.previewCv(buildCvRequest(values), controller.signal).then(
      (preview) => {
        setReview({ key, preview });
        setReviewing(false);
      },
      (failure: unknown) => {
        if (isAborted(failure)) return;
        setReviewError(toShownError(failure));
        setReviewing(false);
      },
    );
  }

  function handleSave() {
    const controller = new AbortController();
    saveAbort.current = controller;
    setSaving(true);
    setSaveError(null);
    setSaved(null);
    const savedLabel = trimmedLabel;
    client.ingestCv(buildCvRequest(values), controller.signal).then(
      async (result) => {
        setSaved({ label: savedLabel, chunks: result.chunks });
        await loadCandidates();
        setSaving(false);
      },
      (failure: unknown) => {
        if (isAborted(failure)) return;
        setSaveError(toShownError(failure));
        setSaving(false);
      },
    );
  }

  // A file that is still being read is about to replace the text: wait for it.
  const importing = importState.kind === 'reading';
  const canReview = formValid && !reviewing && !saving && !importing;
  const canSave =
    reviewed && formValid && !saving && !reviewing && !importing && saved === null;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-10 px-4 py-8 sm:space-y-12 sm:px-6 sm:py-14">
      <AppHeader
        current="profile"
        title="Your profile"
        description="Load your CV once. It is redacted before anything is stored or sent to Gemini, and you review the result first."
      />

      <div
        role="note"
        className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${tone.amber}`}
      >
        <span aria-hidden="true">▲</span>
        <p>
          <strong>Local use only: this API has no authentication yet.</strong>{' '}
          Run it on your own machine and do not expose it to a network: anyone
          who can reach it can read or delete stored profiles.
        </p>
      </div>

      <section aria-labelledby="step-cv" className={`space-y-6 p-5 sm:p-8 ${card}`}>
        <h2 id="step-cv" className={sectionHeading}>
          1. Your CV
        </h2>
        <CvInput
          text={text}
          onTextChange={edited(setText)}
          onFile={handleFile}
          importState={importState}
        />
        <CvHowTo />
      </section>

      <section
        aria-labelledby="step-settings"
        className={`space-y-6 p-5 sm:p-8 ${card}`}
      >
        <h2 id="step-settings" className={sectionHeading}>
          2. Settings
        </h2>
        <ProfileSettings
          label={label}
          onLabelChange={edited(setLabel)}
          terms={terms}
          onTermsChange={edited(setTerms)}
          country={country}
          onCountryChange={edited(setCountry)}
          authorized={authorized}
          onAuthorizedChange={edited(setAuthorized)}
          utcOffset={utcOffset}
          onUtcOffsetChange={edited(setUtcOffset)}
        />
      </section>

      <section
        aria-labelledby="step-review"
        className={`space-y-6 p-5 sm:p-8 ${card}`}
      >
        <h2 id="step-review" className={sectionHeading}>
          3. Review and save
        </h2>
        <p className={muted}>
          Review shows the redacted text exactly as it will be stored. Nothing
          is saved or sent to Gemini until you press Save profile.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canReview}
            onClick={handleReview}
            className={`${secondaryButton} min-h-11 w-full sm:w-auto`}
          >
            {reviewing ? <Spinner /> : null}
            {reviewing ? 'Reviewing…' : 'Review'}
          </button>
        </div>
        <div role="status" aria-label="Review status" className="text-sm">
          {reviewing ? (
            <p className={muted}>Redacting and splitting the text…</p>
          ) : null}
          {reviewOutdated && !reviewing ? (
            <p className={`rounded-xl border p-3 font-medium ${tone.amber}`}>
              The text or the terms changed since this review. Review again
              before saving.
            </p>
          ) : null}
        </div>
        {reviewError !== null ? (
          <ErrorNotice
            message={reviewError.message}
            details={reviewError.details}
          />
        ) : null}
        {reviewed && review !== null ? (
          <ReviewPanel preview={review.preview} headingId={reviewHeadingId} />
        ) : null}

        <div role="status" aria-label="Replace warning">
          {existing !== null && !justSaved ? (
            <p className={`flex items-start gap-3 rounded-xl border p-3.5 text-sm font-medium ${tone.amber}`}>
              <span aria-hidden="true">▲</span>
              <span>
                A profile named “{existing.label}” already exists (
                {existing.evidenceCount} evidence{' '}
                {existing.evidenceCount === 1 ? 'item' : 'items'}). Saving
                replaces its stored evidence with this CV. The country,
                authorized countries and UTC offset above replace the stored
                ones too.
              </span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className={`${primaryButton} w-full sm:w-auto`}
          >
            {saving ? <Spinner className="size-5" /> : null}
            {saving ? 'Saving…' : 'Save profile'}
          </button>
        </div>
        <div role="status" aria-label="Save status" className="text-sm">
          {saving ? (
            <p className="inline-flex items-center gap-2 rounded-full bg-violet-100 px-4 py-1.5 font-medium text-violet-900 dark:bg-violet-400/20 dark:text-violet-100">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-violet-600 motion-safe:animate-pulse dark:bg-violet-300"
              />
              Saving “{trimmedLabel}”: embedding the evidence with Gemini. This
              can take a minute…
            </p>
          ) : null}
          {saved !== null ? (
            <p className="flex flex-wrap items-start gap-x-3 gap-y-1 font-medium text-emerald-800 dark:text-emerald-200">
              <span className="flex items-start gap-2">
                <span aria-hidden="true">✓</span>
                <span>
                  Profile “{saved.label}” saved: {saved.chunks} evidence{' '}
                  {saved.chunks === 1 ? 'chunk' : 'chunks'} stored.
                </span>
              </span>
              <Link href="/" className={textLink}>
                Analyze a posting
              </Link>
            </p>
          ) : null}
        </div>
        {saveError !== null ? (
          <ErrorNotice message={saveError.message} details={saveError.details} />
        ) : null}
      </section>

      <StoredProfiles
        client={client}
        candidates={candidates}
        status={candidatesStatus}
        error={candidatesError}
        onRefresh={() => {
          setCandidatesStatus('loading');
          return loadCandidates();
        }}
      />
    </div>
  );
}
