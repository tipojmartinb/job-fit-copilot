import type { MatchResult } from '@/lib/schemas';
import { RecommendationBadge } from './Badge';

export function formatElapsed(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

interface SummaryCardProps {
  summary: MatchResult['summary'];
  meta: MatchResult['meta'];
}

export function SummaryCard({ summary, meta }: SummaryCardProps) {
  const counts = [
    { label: 'Covered', value: summary.covered },
    { label: 'Partial', value: summary.partial },
    { label: 'Missing', value: summary.missing },
  ];
  return (
    <section
      aria-labelledby="summary-heading"
      className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <h3 id="summary-heading" className="sr-only">
        Summary
      </h3>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Recommendation
          </p>
          <RecommendationBadge recommendation={summary.recommendation} />
        </div>
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Score</p>
          <p className="text-3xl font-semibold tabular-nums">
            {summary.scorePct === null ? 'n/a' : `${summary.scorePct}%`}
          </p>
        </div>
        <ul
          aria-label="Requirement counts"
          className="flex gap-6"
        >
          {counts.map(({ label, value }) => (
            <li key={label} className="text-center">
              <span className="block text-2xl font-semibold tabular-nums">
                {value}
              </span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                {label}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
        Model {meta.model} · {formatElapsed(meta.elapsedMs)}
      </p>
      {meta.downgradedUngrounded > 0 ? (
        <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">
          {meta.downgradedUngrounded} verdict(s) were downgraded to missing
          because the model cited no valid evidence.
        </p>
      ) : null}
    </section>
  );
}
