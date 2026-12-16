import type { JobSummary } from '@/lib/schemas';
import { CompactRecommendationBadge } from './Badge';
import { itemCard, muted, secondaryButton, sectionHeading, tone } from './ui';

export type RecentJobsStatus = 'loading' | 'ready' | 'error';

interface RecentJobsProps {
  jobs: readonly JobSummary[];
  status: RecentJobsStatus;
  error: string | null;
  selectedJobId: string | null;
  onSelect: (jobId: string) => void;
  onRefresh: () => void;
  /** True while another operation runs: selecting is disabled. */
  disabled: boolean;
}

const dateFormat = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function RecentJobs({
  jobs,
  status,
  error,
  selectedJobId,
  onSelect,
  onRefresh,
  disabled,
}: RecentJobsProps) {
  return (
    <section aria-labelledby="recent-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent-heading" className={sectionHeading}>
          Recent analyses
        </h2>
        <button
          type="button"
          onClick={onRefresh}
          className={secondaryButton}
        >
          Refresh
        </button>
      </div>
      {status === 'loading' ? (
        <div className="mt-4 space-y-3">
          <p role="status" className={muted}>
            Loading recent analyses…
          </p>
          <div aria-hidden="true" className="space-y-3">
            {[0, 1].map((position) => (
              <div
                key={position}
                className="h-[4.5rem] rounded-2xl bg-violet-100/70 motion-safe:animate-pulse dark:bg-white/[0.06]"
              />
            ))}
          </div>
        </div>
      ) : null}
      {status === 'error' ? (
        <div
          role="alert"
          className={`mt-4 flex items-start gap-3 rounded-2xl border p-4 ${tone.red}`}
        >
          <span aria-hidden="true" className="font-bold">
            !
          </span>
          <p>{error}</p>
        </div>
      ) : null}
      {status === 'ready' && jobs.length === 0 ? (
        <p
          className={`mt-4 rounded-2xl border border-dashed border-violet-300 px-5 py-8 text-center dark:border-white/20 ${muted}`}
        >
          No analyses yet. Paste a posting above to start.
        </p>
      ) : null}
      {jobs.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {jobs.map((job) => {
            const selected = job.id === selectedJobId;
            return (
              <li key={job.id}>
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => onSelect(job.id)}
                  className={`group flex min-h-[4.5rem] w-full items-center gap-4 p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:px-5 ${
                    selected
                      ? 'rounded-2xl border border-violet-500 bg-violet-50 ring-1 ring-violet-500 dark:border-violet-400 dark:bg-violet-500/20 dark:ring-violet-400'
                      : `${itemCard} enabled:hover:border-violet-300 enabled:hover:bg-violet-50/70 dark:enabled:hover:border-white/25 dark:enabled:hover:bg-white/10`
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-zinc-900 dark:text-white">
                      {job.title}
                    </span>
                    <span
                      className={`mt-0.5 flex flex-wrap items-baseline gap-x-3 text-sm ${muted}`}
                    >
                      <span className="font-medium text-zinc-700 dark:text-zinc-100">
                        {job.company ?? 'Company not stated'}
                      </span>
                      {' '}
                      <time dateTime={job.createdAt}>
                        {dateFormat.format(new Date(job.createdAt))}
                      </time>
                    </span>
                    {job.match !== undefined ? (
                      <span className="mt-2 flex flex-wrap items-center gap-2">
                        {job.match === null ? (
                          <span className={`text-sm ${muted}`}>Not analyzed yet</span>
                        ) : (
                          <>
                            <CompactRecommendationBadge
                              recommendation={job.match.recommendation}
                            />
                            {job.match.score !== null ? (
                              <span className="text-sm font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
                                {job.match.score}%
                              </span>
                            ) : null}
                          </>
                        )}
                      </span>
                    ) : null}
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    fill="none"
                    className={`size-5 shrink-0 transition-transform motion-safe:group-enabled:group-hover:translate-x-0.5 ${
                      selected
                        ? 'text-violet-700 dark:text-violet-200'
                        : 'text-violet-500 dark:text-violet-300'
                    }`}
                  >
                    <path
                      d="M7.5 4.5l5.5 5.5-5.5 5.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
