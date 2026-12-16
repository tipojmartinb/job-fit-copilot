/**
 * Shared Tailwind class strings, so every card, button and field looks the
 * same. One accent color (violet); green / amber / red are reserved for status
 * and always come with text and an icon. Dark mode uses translucent "glass"
 * surfaces over the page gradient (see `globals.css`).
 */

/** Large panel: the form and the summary. */
export const card =
  'rounded-3xl border border-violet-100 bg-white shadow-lg shadow-violet-900/5 dark:border-white/10 dark:bg-white/[0.08] dark:shadow-black/30 dark:backdrop-blur-md';

/** Smaller item: flags, requirements, recent analyses. */
export const itemCard =
  'rounded-2xl border border-violet-100 bg-white shadow-sm shadow-violet-900/5 dark:border-white/10 dark:bg-white/[0.07] dark:shadow-none dark:backdrop-blur-md';

/** Section title (h2). */
export const sectionHeading =
  'text-xl font-semibold tracking-tight text-zinc-900 dark:text-white';

/** Subsection title (h3). */
export const subHeading =
  'text-lg font-semibold tracking-tight text-zinc-900 dark:text-white';

const buttonBase =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-base font-semibold transition-all disabled:cursor-not-allowed';

/** The one primary action of a view. */
export const primaryButton = `${buttonBase} bg-violet-600 text-white shadow-lg shadow-violet-600/30 hover:bg-violet-700 hover:shadow-violet-600/50 active:bg-violet-800 disabled:border disabled:border-zinc-300 disabled:bg-zinc-100 disabled:text-zinc-600 disabled:shadow-none dark:shadow-violet-500/40 dark:hover:shadow-violet-500/60 dark:disabled:border-white/15 dark:disabled:bg-white/10 dark:disabled:text-zinc-300`;

/** Refresh, Cancel, Retry, Run match, Hide result... */
export const secondaryButton =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-violet-200 bg-white px-5 text-sm font-medium text-violet-900 shadow-xs transition-colors hover:border-violet-300 hover:bg-violet-50 active:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/20 dark:bg-white/10 dark:text-white dark:shadow-none dark:hover:border-white/30 dark:hover:bg-white/20 dark:active:bg-white/25';

/** Selects and the textarea. */
export const field =
  'w-full rounded-xl border border-violet-200 bg-white px-4 py-2.5 text-base text-zinc-900 shadow-xs transition-colors placeholder:text-zinc-500 hover:border-violet-300 focus-visible:border-violet-600 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-violet-600 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:opacity-70 dark:border-white/15 dark:bg-black/30 dark:text-white dark:shadow-none dark:placeholder:text-zinc-400 dark:hover:border-white/30 dark:focus-visible:border-violet-400 dark:focus-visible:outline-violet-400 dark:disabled:bg-black/20';

export const fieldLabel =
  'mb-1.5 block text-sm font-medium text-zinc-800 dark:text-zinc-100';

/** Muted secondary text. */
export const muted = 'text-zinc-600 dark:text-zinc-300';

/** Status tones for notices (text + border + background). */
export const tone = {
  red: 'border-red-300 bg-red-50 text-red-900 dark:border-red-400/40 dark:bg-red-500/15 dark:text-red-100',
  amber:
    'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-100',
  violet:
    'border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-400/40 dark:bg-violet-500/15 dark:text-violet-100',
  neutral:
    'border-zinc-200 bg-white/70 text-zinc-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-100',
} as const;

/** A removable tag (terms to hide, authorized countries). */
export const chip =
  'inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 py-1 pr-1 pl-3 text-sm font-medium text-violet-900 dark:border-violet-400/40 dark:bg-violet-500/20 dark:text-violet-50';

/** Text link in body copy. */
export const textLink =
  'font-medium text-violet-700 underline underline-offset-2 hover:text-violet-900 dark:text-violet-200 dark:hover:text-white';
