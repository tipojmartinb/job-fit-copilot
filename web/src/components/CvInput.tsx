'use client';

import { useId, type ChangeEvent } from 'react';
import { CV_MAX_CHARS, CV_MIN_CHARS, checkCvText } from '@/lib/profile-form';
import { ClearButton } from './ClearButton';
import { ErrorNotice } from './ErrorNotice';
import { Spinner } from './Spinner';
import { field, fieldLabel, muted } from './ui';

export type FileImportState =
  | { kind: 'idle' }
  | { kind: 'reading'; fileName: string }
  | { kind: 'done'; fileName: string; characters: number }
  | { kind: 'error'; message: string };

interface CvInputProps {
  text: string;
  onTextChange: (text: string) => void;
  onFile: (file: File) => void;
  importState: FileImportState;
}

/** The CV textarea and the file picker (.txt, .pdf, .docx, read in the browser). */
export function CvInput({
  text,
  onTextChange,
  onFile,
  importState,
}: CvInputProps) {
  const id = useId();
  const check = checkCvText(text);
  const showProblem = text !== '' && !check.valid;
  // A file that was not UTF-8 (for example Latin-1) is decoded with U+FFFD in
  // place of the characters it could not read: say so while any remain.
  const unreadable = importState.kind === 'done' && text.includes('\uFFFD');
  const counterId = `${id}-counter`;
  const problemId = `${id}-problem`;

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (file === undefined) return;
    onFile(file);
    // Lets the same file be picked again after fixing it.
    input.value = '';
  }

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor={`${id}-file`} className={fieldLabel}>
          Import a file (.txt, .pdf or .docx, up to 5 MB)
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".txt,.pdf,.docx,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={onPick}
          aria-describedby={`${id}-privacy`}
          className="block w-full cursor-pointer rounded-xl border border-violet-200 bg-white text-sm text-zinc-800 file:mr-4 file:min-h-11 file:cursor-pointer file:border-0 file:bg-violet-600 file:px-5 file:text-sm file:font-semibold file:text-white hover:file:bg-violet-700 dark:border-white/15 dark:bg-black/30 dark:text-zinc-100"
        />
        <p id={`${id}-privacy`} className={`mt-2 flex gap-2 text-sm ${muted}`}>
          <span aria-hidden="true">🔒</span>
          <span>
            The file is read and converted to text in this browser and never
            uploaded. The text appears below so you can review and fix it; only
            what you review and save is sent to your API.
          </span>
        </p>
        <div role="status" aria-label="File import" className="mt-3 text-sm">
          {importState.kind === 'reading' ? (
            <p className="inline-flex items-center gap-2 rounded-full bg-violet-100 px-4 py-1.5 font-medium text-violet-900 dark:bg-violet-400/20 dark:text-violet-100">
              <Spinner />
              Reading {importState.fileName} in your browser…
            </p>
          ) : null}
          {importState.kind === 'done' ? (
            <p className="flex items-start gap-2 font-medium text-emerald-800 dark:text-emerald-200">
              <span aria-hidden="true">✓</span>
              <span>
                Loaded {importState.fileName} ({importState.characters}{' '}
                characters). Review and fix the text below.
              </span>
            </p>
          ) : null}
          {unreadable ? (
            <p className="mt-2 flex items-start gap-2 font-medium text-amber-800 dark:text-amber-200">
              <span aria-hidden="true">▲</span>
              <span>
                Some characters could not be read; check the text before
                continuing.
              </span>
            </p>
          ) : null}
        </div>
        {importState.kind === 'error' ? (
          <div className="mt-3">
            <ErrorNotice message={importState.message} />
          </div>
        ) : null}
      </div>

      <div>
        <div className="mb-1.5 flex items-end justify-between gap-4">
          <label htmlFor={`${id}-text`} className="text-sm font-medium text-zinc-800 dark:text-zinc-100">
            CV text
          </label>
          {text !== '' ? (
            <ClearButton field="CV text" onClear={() => onTextChange('')} />
          ) : null}
        </div>
        <textarea
          id={`${id}-text`}
          className={`${field} min-h-72 resize-y font-sans leading-relaxed`}
          value={text}
          aria-invalid={showProblem}
          aria-describedby={
            showProblem ? `${counterId} ${problemId}` : counterId
          }
          onChange={(event) => onTextChange(event.target.value)}
          placeholder="Paste the text of your CV here, or import a file above"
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
            {check.length} / {CV_MAX_CHARS} characters (minimum {CV_MIN_CHARS})
          </p>
        </div>
      </div>
    </div>
  );
}
