import { sortRequirements } from '@/lib/ordering';
import type { JobView } from '@/lib/analysis';
import type { MatchResult } from '@/lib/schemas';
import { FlagList } from './FlagList';
import { RequirementRow } from './RequirementRow';
import { SummaryCard } from './SummaryCard';
import { muted, primaryButton, secondaryButton, sectionHeading, subHeading, tone } from './ui';

interface ResultViewProps {
  job: JobView;
  /** Null when no match is stored for the selected candidate. */
  match: MatchResult | null;
  onRunMatch: () => void;
  /** Hides the result; the button is shown only when provided. */
  onClose?: () => void;
  /** True while another operation runs. */
  disabled: boolean;
}

export function ResultView({ job, match, onRunMatch, onClose, disabled }: ResultViewProps) {
  const { requirements: posting } = job;
  const facts = [
    posting.seniority,
    posting.workModel !== 'unknown' ? posting.workModel : null,
    posting.employmentType !== 'unknown' ? posting.employmentType : null,
    posting.timezone,
  ].filter((fact): fact is string => fact !== null);

  return (
    <section aria-labelledby="result-heading" className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 id="result-heading" className={`text-2xl sm:text-3xl ${sectionHeading}`}>
            {posting.title}
            {posting.company !== null ? (
              <span className={`font-normal ${muted}`}> · {posting.company}</span>
            ) : null}
          </h2>
          {facts.length > 0 ? (
            <p className={`mt-1.5 text-sm ${muted}`}>{facts.join(' · ')}</p>
          ) : null}
        </div>
        {onClose !== undefined ? (
          <button type="button" onClick={onClose} className={secondaryButton}>
            Hide result
          </button>
        ) : null}
      </header>

      {match === null ? (
        <div className={`rounded-3xl border p-5 sm:p-6 ${tone.amber}`}>
          <p>No match is stored for this job and the selected candidate.</p>
          <button
            type="button"
            onClick={onRunMatch}
            disabled={disabled}
            className={`mt-4 ${primaryButton}`}
          >
            Run match
          </button>
        </div>
      ) : (
        <>
          <SummaryCard summary={match.summary} meta={match.meta} />
          <div>
            <h3 className={`mb-3 ${subHeading}`}>Flags</h3>
            <FlagList flags={match.flags} />
          </div>
          <div>
            <h3 className={`mb-3 ${subHeading}`}>
              Requirements ({match.requirements.length})
            </h3>
            {match.requirements.length === 0 ? (
              <p className={muted}>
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
