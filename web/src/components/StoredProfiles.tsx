'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, type ProfileClient } from '@/lib/api';
import type { Candidate, StoredEvidence } from '@/lib/schemas';
import { ConfirmDialog } from './ConfirmDialog';
import { ErrorNotice } from './ErrorNotice';
import { Spinner } from './Spinner';
import { itemCard, muted, secondaryButton, sectionHeading } from './ui';

export type CandidatesStatus = 'loading' | 'ready' | 'error';

interface StoredProfilesProps {
  client: ProfileClient;
  candidates: readonly Candidate[];
  status: CandidatesStatus;
  error: string | null;
  /** Reloads the list; resolves when it is up to date. */
  onRefresh: () => Promise<void>;
}

type EvidenceState =
  | { kind: 'loading' }
  | { kind: 'ready'; evidence: StoredEvidence[] }
  | { kind: 'error'; message: string };

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

const items = (n: number) => `${n} evidence ${n === 1 ? 'item' : 'items'}`;

function messageOf(failure: unknown): string {
  return failure instanceof ApiError
    ? failure.message
    : 'Something unexpected went wrong.';
}

/** Stored profiles: view the stored evidence, delete with a confirmation. */
export function StoredProfiles({
  client,
  candidates,
  status,
  error,
  onRefresh,
}: StoredProfilesProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<EvidenceState>({ kind: 'loading' });
  const [pendingDelete, setPendingDelete] = useState<Candidate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const evidenceAbort = useRef<AbortController | null>(null);

  useEffect(() => () => evidenceAbort.current?.abort(), []);

  function toggleEvidence(candidate: Candidate) {
    evidenceAbort.current?.abort();
    if (openId === candidate.id) {
      setOpenId(null);
      return;
    }
    const controller = new AbortController();
    evidenceAbort.current = controller;
    setOpenId(candidate.id);
    setEvidence({ kind: 'loading' });
    setNotice(null);
    client.listEvidence(candidate.id, controller.signal).then(
      (list) => setEvidence({ kind: 'ready', evidence: list.evidence }),
      (failure: unknown) => {
        if (failure instanceof ApiError && failure.kind === 'aborted') return;
        setEvidence({ kind: 'error', message: messageOf(failure) });
      },
    );
  }

  function confirmDelete(candidate: Candidate) {
    setDeleting(true);
    setDeleteError(null);
    client.deleteCandidate(candidate.id, new AbortController().signal).then(
      async () => {
        if (openId === candidate.id) setOpenId(null);
        setPendingDelete(null);
        setNotice(`Profile “${candidate.label}” deleted.`);
        await onRefresh();
        setDeleting(false);
      },
      (failure: unknown) => {
        setPendingDelete(null);
        setDeleteError(messageOf(failure));
        setDeleting(false);
      },
    );
  }

  return (
    <section aria-labelledby="stored-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="stored-heading" className={sectionHeading}>
          Stored profiles
        </h2>
        <button
          type="button"
          onClick={() => {
            setNotice(null);
            void onRefresh();
          }}
          className={secondaryButton}
        >
          Refresh
        </button>
      </div>
      <p className={`mt-2 text-sm ${muted}`}>
        These are the profiles the Analyze page can use. Saving a profile or
        deleting one updates that list the next time the page loads.
      </p>

      <div role="status" aria-label="Profile status" className="mt-3 text-sm">
        {notice !== null ? (
          <p className="flex items-start gap-2 font-medium text-emerald-800 dark:text-emerald-200">
            <span aria-hidden="true">✓</span>
            <span>{notice}</span>
          </p>
        ) : null}
      </div>

      {status === 'loading' ? (
        <p role="status" className={`mt-4 flex items-center gap-2 ${muted}`}>
          <Spinner />
          Loading stored profiles…
        </p>
      ) : null}
      {error !== null ? (
        <div className="mt-4">
          <ErrorNotice message={error} />
        </div>
      ) : null}
      {deleteError !== null ? (
        <div className="mt-4">
          <ErrorNotice message={deleteError} />
        </div>
      ) : null}
      {status === 'ready' && candidates.length === 0 ? (
        <p
          className={`mt-4 rounded-2xl border border-dashed border-violet-300 px-5 py-8 text-center dark:border-white/20 ${muted}`}
        >
          No profile stored yet.
        </p>
      ) : null}

      {candidates.length > 0 ? (
        <ul aria-label="Stored profiles" className="mt-4 space-y-3">
          {candidates.map((candidate) => {
            const open = openId === candidate.id;
            return (
              <li key={candidate.id} className={`p-4 sm:p-5 ${itemCard}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold break-all text-zinc-900 dark:text-white">
                      <span>{candidate.label}</span>
                    </p>
                    <p className={`mt-0.5 text-sm ${muted}`}>
                      <span>{items(candidate.evidenceCount)}</span>
                      {' · saved '}
                      <time dateTime={candidate.createdAt}>
                        {dateFormat.format(new Date(candidate.createdAt))}
                      </time>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-label={`${open ? 'Hide' : 'View'} evidence for ${candidate.label}`}
                      onClick={() => toggleEvidence(candidate)}
                      className={secondaryButton}
                    >
                      {open ? 'Hide evidence' : 'View evidence'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${candidate.label}`}
                      disabled={deleting}
                      onClick={() => {
                        setNotice(null);
                        setDeleteError(null);
                        setPendingDelete(candidate);
                      }}
                      className={`${secondaryButton} border-red-300 text-red-800 hover:border-red-400 hover:bg-red-50 dark:border-red-400/40 dark:text-red-200 dark:hover:bg-red-500/15`}
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {open ? (
                  <div className="mt-4 space-y-3 border-t border-violet-100 pt-4 dark:border-white/10">
                    {evidence.kind === 'loading' ? (
                      <p role="status" className={`flex items-center gap-2 text-sm ${muted}`}>
                        <Spinner />
                        Loading evidence…
                      </p>
                    ) : null}
                    {evidence.kind === 'error' ? (
                      <ErrorNotice message={evidence.message} />
                    ) : null}
                    {evidence.kind === 'ready' ? (
                      <>
                        <p className={`text-sm ${muted}`}>
                          These are the fragments stored for this profile, in
                          CV order. Check that nothing personal remains (names,
                          addresses, ID numbers).
                        </p>
                        <ol
                          aria-label={`Stored evidence of ${candidate.label}`}
                          className="space-y-2.5"
                        >
                          {evidence.evidence.map((item) => (
                            <li
                              key={item.id}
                              className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 text-sm dark:border-white/10 dark:bg-black/20"
                            >
                              <p className="font-medium">{item.source}</p>
                              <p className="mt-1 whitespace-pre-wrap">
                                {item.text}
                              </p>
                            </li>
                          ))}
                        </ol>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {pendingDelete !== null ? (
        <ConfirmDialog
          title={`Delete profile “${pendingDelete.label}”?`}
          confirmLabel="Delete profile"
          busy={deleting}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => confirmDelete(pendingDelete)}
        >
          <p>
            This permanently removes its {items(pendingDelete.evidenceCount)}{' '}
            and the stored analyses that used this profile. It cannot be
            undone.
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
