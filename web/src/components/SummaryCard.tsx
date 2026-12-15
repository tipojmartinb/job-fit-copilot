import type { MatchResult } from '@/lib/schemas';
import { RecommendationBadge } from './Badge';
import { card, muted } from './ui';

export function formatElapsed(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

interface SummaryCardProps {
  summary: MatchResult['summary'];
  meta: MatchResult['meta'];
}

export function SummaryCard({ summary, meta }: SummaryCardProps) {
  const counts = [
    { label: 'Covered', value: summary.covered, icon: '✓', dot: 'bg-emerald-600 dark:bg-emerald-300' },
    { label: 'Partial', value: summary.partial, icon: '◐', dot: 'bg-amber-600 dark:bg-amber-300' },
    { label: 'Missing', value: summary.missing, icon: '✕', dot: 'bg-red-600 dark:bg-red-300' },
  ];
  return (
    <section
      aria-labelledby="summary-heading"
      className={`relative overflow-hidden bg-linear-to-br from-white to-violet-50 p-5 sm:p-8 dark:from-white/[0.1] dark:to-white/[0.05] ${card}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-violet-300/20 blur-3xl dark:bg-violet-500/30"
      />
      <h3 id="summary-heading" className="sr-only">
        Summary
      </h3>
      <div className="relative grid gap-6 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-5">
          <div>
            <p className={`mb-1.5 text-sm font-medium ${muted}`}>
              Recommendation
            </p>
            <RecommendationBadge recommendation={summary.recommendation} />
          </div>
          <div>
            <p className={`text-sm font-medium ${muted}`}>Score</p>
            <p className="text-5xl leading-tight font-bold tracking-tight tabular-nums text-violet-800 dark:text-violet-200">
              {summary.scorePct === null ? 'n/a' : `${summary.scorePct}%`}
            </p>
          </div>
        </div>
        <ul aria-label="Requirement counts" className="grid grid-cols-3 gap-2 sm:gap-3">
          {counts.map(({ label, value, icon, dot }) => (
            <li
              key={label}
              className="rounded-2xl border border-violet-100 bg-violet-50/70 px-2 py-3 text-center sm:min-w-24 sm:px-4 dark:border-white/10 dark:bg-black/20"
            >
              <span className="block text-2xl font-semibold tabular-nums text-zinc-900 dark:text-white">
                {value}
              </span>
              <span className={`inline-flex items-center gap-1.5 text-sm ${muted}`}>
                <span
                  aria-hidden="true"
                  className={`flex size-4 items-center justify-center rounded-full text-[10px] leading-none font-bold text-white dark:text-zinc-950 ${dot}`}
                >
                  {icon}
                </span>
                <span>{label}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p
        className={`relative mt-6 border-t border-violet-100 pt-4 text-sm dark:border-white/10 ${muted}`}
      >
        Model {meta.model} · {formatElapsed(meta.elapsedMs)}
      </p>
      {meta.downgradedUngrounded > 0 ? (
        <p className="relative mt-3 flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-100">
          <span aria-hidden="true">▲</span>
          <span>
            {meta.downgradedUngrounded} verdict(s) were downgraded to missing
            because the model cited no valid evidence.
          </span>
        </p>
      ) : null}
    </section>
  );
}
