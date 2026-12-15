import type { EvidenceHit } from '@/lib/schemas';

interface EvidenceListProps {
  evidence: readonly EvidenceHit[];
  /** Ids of the evidence the verdict relies on. */
  citedIds: readonly string[];
}

/** Retrieved CV evidence in rank order (closest first). */
export function EvidenceList({ evidence, citedIds }: EvidenceListProps) {
  return (
    <ol className="space-y-2.5">
      {evidence.map((item, position) => {
        const cited = citedIds.includes(item.id);
        return (
          <li
            key={item.id}
            data-testid="evidence-item"
            className={`rounded-xl border p-3.5 text-sm ${
              cited
                ? 'border-emerald-400 bg-emerald-50 dark:border-emerald-400/50 dark:bg-emerald-400/10'
                : 'border-zinc-200 bg-zinc-50/70 dark:border-white/10 dark:bg-black/20'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 dark:text-zinc-300">
              <span className="font-semibold">#{position + 1}</span>
              <span>distance {item.distance.toFixed(3)}</span>
              {cited ? (
                <span className="rounded-full border border-emerald-500 px-2 py-0.5 font-semibold text-emerald-800 dark:text-emerald-200">
                  <span aria-hidden="true">✓ </span>Cited
                </span>
              ) : null}
            </div>
            <p className="mt-1 font-medium">{item.source}</p>
            <p className="mt-1 whitespace-pre-wrap">{item.text}</p>
          </li>
        );
      })}
    </ol>
  );
}
