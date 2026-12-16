import { muted } from './ui';

/**
 * A collapsible guide to get a CV as plain text: the fallback when a file
 * cannot be imported (or the user prefers to paste). Each app name appears
 * once, in bold, followed by the steps.
 */
export function CvHowTo() {
  return (
    <details className="group rounded-2xl border border-violet-200 bg-violet-50/60 dark:border-white/15 dark:bg-white/[0.05]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 text-sm font-semibold text-violet-900 hover:bg-violet-100/70 dark:text-violet-100 dark:hover:bg-white/10 [&::-webkit-details-marker]:hidden">
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        >
          <path
            d="M7.5 4.5l5.5 5.5-5.5 5.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Get your CV as text
      </summary>
      <div className={`space-y-3 px-4 pt-1 pb-4 text-sm ${muted}`}>
        <p>
          Any of these gives you plain text you can paste above. Pasting always
          works, even when a file cannot be imported.
        </p>
        <ul className="space-y-2">
          <li>
            <strong className="text-zinc-900 dark:text-white">Word</strong>:
            File, Save As, choose “Plain Text (.txt)”. Or press select all
            (Ctrl+A, or Cmd+A on a Mac), copy, and paste here.
          </li>
          <li>
            <strong className="text-zinc-900 dark:text-white">Google Docs</strong>
            : File, Download, Plain text (.txt). Or select all, copy, and paste
            here.
          </li>
          <li>
            <strong className="text-zinc-900 dark:text-white">Pages</strong>:
            File, Export To, Plain Text. Or select all (Cmd+A), copy, and paste
            here.
          </li>
          <li>
            <strong className="text-zinc-900 dark:text-white">PDF</strong>: open
            the file in your viewer or browser, select all (Ctrl+A or Cmd+A),
            copy, and paste here. If you cannot select any text, it is a scan
            (an image): export your CV again from the original document.
          </li>
        </ul>
        <p>
          Check the pasted text: headings and bullets should read in order. You
          can edit it before reviewing.
        </p>
      </div>
    </details>
  );
}
