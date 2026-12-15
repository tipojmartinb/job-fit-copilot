import { sortFlags } from '@/lib/ordering';
import type { Flag, Severity } from '@/lib/schemas';
import { SeverityBadge } from './Badge';
import { muted } from './ui';

/** Border and background by severity; the badge adds the text and the icon. */
const SEVERITY_SURFACE: Record<Severity, string> = {
  blocker:
    'border-red-300 bg-red-50 dark:border-red-400/40 dark:bg-red-500/10',
  warning:
    'border-amber-300 bg-amber-50 dark:border-amber-400/40 dark:bg-amber-500/10',
  info: 'border-slate-300 bg-slate-50 dark:border-white/15 dark:bg-white/[0.06]',
};

export function FlagList({ flags }: { flags: readonly Flag[] }) {
  if (flags.length === 0) {
    return (
      <p
        className={`flex items-center gap-2 rounded-2xl border border-dashed border-violet-200 px-4 py-3 dark:border-white/15 ${muted}`}
      >
        <span aria-hidden="true">✓</span>
        <span>No flags raised.</span>
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {sortFlags(flags).map((flag, position) => (
        <li
          key={`${flag.code}-${position}`}
          className={`rounded-2xl border p-4 ${SEVERITY_SURFACE[flag.severity]}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={flag.severity} />
            <span className="rounded-full bg-black/5 px-2.5 py-0.5 font-mono text-xs text-zinc-700 dark:bg-white/10 dark:text-zinc-200">
              {flag.code}
            </span>
          </div>
          <p className="mt-2.5 text-zinc-900 dark:text-white">{flag.message}</p>
          {flag.source !== '' ? (
            <p className={`mt-1.5 text-sm ${muted}`}>
              Source: <q>{flag.source}</q>
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
