import type { MatchedRequirement } from '@/lib/schemas';
import { VerdictBadge } from './Badge';
import { EvidenceList } from './EvidenceList';
import { itemCard, muted } from './ui';

const chip =
  'rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-900 dark:bg-white/10 dark:text-zinc-100';

/** One requirement with its verdict; renders an `<li>`, put it inside a list. */
export function RequirementRow({
  requirement,
}: {
  requirement: MatchedRequirement;
}) {
  const { evidence } = requirement;
  return (
    <li className={`p-4 sm:p-5 ${itemCard}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h4 className="text-base font-semibold text-zinc-900 dark:text-white">
          {requirement.name}
        </h4>
        <VerdictBadge verdict={requirement.verdict} />
      </div>
      <p className="mt-2 flex flex-wrap gap-2">
        <span className={chip}>{requirement.category}</span>
        <span className={chip}>
          {requirement.importance === 'required' ? 'Required' : 'Preferred'}
        </span>
        {requirement.minYears !== null ? (
          <span className={chip}>{requirement.minYears}+ years</span>
        ) : null}
      </p>
      <p className="mt-3 text-zinc-800 dark:text-zinc-100">
        {requirement.rationale}
      </p>
      {evidence.length > 0 ? (
        <details className="group mt-3">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-violet-800 hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-white/10 [&::-webkit-details-marker]:hidden">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="size-4 transition-transform group-open:rotate-90"
            >
              <path
                d="M7.5 4.5l5.5 5.5-5.5 5.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Evidence ({evidence.length})
          </summary>
          <div className="mt-2">
            <EvidenceList
              evidence={evidence}
              citedIds={requirement.citedEvidenceIds}
            />
          </div>
        </details>
      ) : (
        <p className={`mt-3 text-sm ${muted}`}>No evidence was retrieved.</p>
      )}
    </li>
  );
}
