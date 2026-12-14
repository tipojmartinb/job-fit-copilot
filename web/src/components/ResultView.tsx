import { sortRequirements } from '@/lib/ordering';
import type { JobView } from '@/lib/analysis';
import type { MatchResult } from '@/lib/schemas';
import { FlagList } from './FlagList';
import { RequirementRow } from './RequirementRow';
import { SummaryCard } from './SummaryCard';

interface ResultViewProps {
  job: JobView;
  /** Null when no match is stored for the selected candidate. */
  match: MatchResult | null;
  onRunMatch: () => void;
  /** True while another operation runs. */
  disabled: boolean;
}

export function ResultView({ job, match, onRunMatch, disabled }: ResultViewProps) {
  const { requirements: posting } = job;
  const facts = [
    posting.seniority,
    posting.workModel !== 'unknown' ? posting.workModel : null,
    posting.employmentType !== 'unknown' ? posting.employmentType : null,
    posting.timezone,
  ].filter((fact): fact is string => fact !== null);

  return (
    <section aria-labelledby="result-heading" className="space-y-6">
      <header>
        <h2 id="result-heading" className="text-2xl font-semibold">
          {posting.title}
          {posting.company !== null ? (
            <span className="font-normal text-zinc-600 dark:text-zinc-400">
              {' '}
              · {posting.company}
            </span>
          ) : null}
        </h2>
        {facts.length > 0 ? (
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {facts.join(' · ')}
          </p>
        ) : null}
      </header>

      {match === null ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <p>No match is stored for this job and the selected candidate.</p>
          <button
            type="button"
            onClick={onRunMatch}
            disabled={disabled}
            className="mt-3 rounded-md bg-zinc-900 px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Run match
          </button>
        </div>
      ) : (
        <>
          <SummaryCard summary={match.summary} meta={match.meta} />
          <div>
            <h3 className="mb-3 text-lg font-semibold">Flags</h3>
            <FlagList flags={match.flags} />
          </div>
          <div>
            <h3 className="mb-3 text-lg font-semibold">
              Requirements ({match.requirements.length})
            </h3>
            {match.requirements.length === 0 ? (
              <p className="text-zinc-600 dark:text-zinc-400">
                No requirements were extracted from this posting.
              </p>
            ) : (
              <ul className="space-y-3">
                {sortRequirements(match.requirements).map((requirement) => (
                  <RequirementRow
                    key={requirement.index}
                    requirement={requirement}
                  />
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
