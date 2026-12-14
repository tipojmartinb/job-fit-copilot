import type { JobSummary } from '@/lib/schemas';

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
        <h2 id="recent-heading" className="text-xl font-semibold">
          Recent analyses
        </h2>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-md border border-zinc-400 px-3 py-1 text-sm dark:border-zinc-600"
        >
          Refresh
        </button>
      </div>
      {status === 'loading' ? (
        <p role="status" className="mt-3 text-zinc-600 dark:text-zinc-400">
          Loading recent analyses…
        </p>
      ) : null}
      {status === 'error' ? (
        <p role="alert" className="mt-3 text-red-800 dark:text-red-300">
          {error}
        </p>
      ) : null}
      {status === 'ready' && jobs.length === 0 ? (
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          No analyses yet. Paste a posting above to start.
        </p>
      ) : null}
      {jobs.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {jobs.map((job) => (
            <li key={job.id}>
              <button
                type="button"
                disabled={disabled}
                aria-current={job.id === selectedJobId ? 'true' : undefined}
                onClick={() => onSelect(job.id)}
                className={`w-full rounded-lg border p-3 text-left disabled:opacity-60 ${
                  job.id === selectedJobId
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40'
                    : 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800'
                }`}
              >
                <span className="block font-medium">{job.title}</span>
                <span className="block text-sm text-zinc-600 dark:text-zinc-400">
                  {job.company ?? 'Company not stated'} ·{' '}
                  {dateFormat.format(new Date(job.createdAt))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
