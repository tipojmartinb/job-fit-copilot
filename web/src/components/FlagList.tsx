import { sortFlags } from '@/lib/ordering';
import type { Flag } from '@/lib/schemas';
import { SeverityBadge } from './Badge';

export function FlagList({ flags }: { flags: readonly Flag[] }) {
  if (flags.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">No flags raised.</p>
    );
  }
  return (
    <ul className="space-y-3">
      {sortFlags(flags).map((flag, position) => (
        <li
          key={`${flag.code}-${position}`}
          className="rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={flag.severity} />
            <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
              {flag.code}
            </span>
          </div>
          <p className="mt-2">{flag.message}</p>
          {flag.source !== '' ? (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Source: <q>{flag.source}</q>
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
