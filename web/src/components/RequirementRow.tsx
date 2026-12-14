import type { MatchedRequirement } from '@/lib/schemas';
import { VerdictBadge } from './Badge';
import { EvidenceList } from './EvidenceList';

/** One requirement with its verdict; renders an `<li>`, put it inside a list. */
export function RequirementRow({
  requirement,
}: {
  requirement: MatchedRequirement;
}) {
  const { evidence } = requirement;
  return (
    <li className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-base font-semibold">{requirement.name}</h4>
        <VerdictBadge verdict={requirement.verdict} />
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-zinc-600 dark:text-zinc-400">
        <span>{requirement.category}</span>
        <span>
          {requirement.importance === 'required' ? 'Required' : 'Preferred'}
        </span>
        {requirement.minYears !== null ? (
          <span>{requirement.minYears}+ years</span>
        ) : null}
      </p>
      <p className="mt-2">{requirement.rationale}</p>
      {evidence.length > 0 ? (
        <details className="mt-3">
          <summary className="cursor-pointer rounded text-sm font-medium text-sky-800 underline-offset-2 hover:underline dark:text-sky-300">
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
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          No evidence was retrieved.
        </p>
      )}
    </li>
  );
}
