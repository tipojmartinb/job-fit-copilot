import type { ReactNode } from 'react';
import type { Recommendation, Severity, Verdict } from '@/lib/schemas';

/**
 * Status badges. The meaning is always carried by the text; the icon and the
 * color only reinforce it (so it works without color vision).
 */
interface BadgeProps {
  icon: string;
  className: string;
  children: ReactNode;
  testId?: string;
}

function Badge({ icon, className, children, testId }: BadgeProps) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-sm font-semibold ${className}`}
    >
      <span aria-hidden="true" className="w-4 text-center">{icon}</span>
      {children}
    </span>
  );
}

const GREEN =
  'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-400/40 dark:bg-emerald-400/15 dark:text-emerald-100';
const AMBER =
  'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-100';
const RED =
  'border-red-300 bg-red-50 text-red-900 dark:border-red-400/40 dark:bg-red-400/15 dark:text-red-100';
/** Info is neutral on purpose: violet is the accent, not a status. */
const SLATE =
  'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-300/30 dark:bg-slate-300/15 dark:text-slate-100';

const VERDICT: Record<Verdict, { label: string; icon: string; className: string }> = {
  covered: { label: 'Covered', icon: '✓', className: GREEN },
  partial: { label: 'Partial', icon: '◐', className: AMBER },
  missing: { label: 'Missing', icon: '✕', className: RED },
};

const SEVERITY: Record<Severity, { label: string; icon: string; className: string }> = {
  blocker: { label: 'Blocker', icon: '✕', className: RED },
  warning: { label: 'Warning', icon: '▲', className: AMBER },
  info: { label: 'Info', icon: 'i', className: SLATE },
};

const RECOMMENDATION: Record<
  Recommendation,
  { label: string; icon: string; className: string }
> = {
  apply: { label: 'Apply', icon: '✓', className: GREEN },
  apply_with_caveats: { label: 'Apply with caveats', icon: '!', className: AMBER },
  skip: { label: 'Skip', icon: '✕', className: RED },
};

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const { label, icon, className } = VERDICT[verdict];
  return (
    <Badge icon={icon} className={className} testId="verdict">
      {label}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const { label, icon, className } = SEVERITY[severity];
  return (
    <Badge icon={icon} className={className} testId="severity">
      {label}
    </Badge>
  );
}

export function RecommendationBadge({
  recommendation,
}: {
  recommendation: Recommendation;
}) {
  const { label, icon, className } = RECOMMENDATION[recommendation];
  return (
    <span
      data-testid="recommendation"
      className={`inline-flex items-center gap-2 rounded-full border px-5 py-1.5 text-xl font-semibold ${className}`}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </span>
  );
}

/** Small recommendation pill for list items (text + icon, never colour alone). */
export function CompactRecommendationBadge({
  recommendation,
}: {
  recommendation: Recommendation;
}) {
  const { label, icon, className } = RECOMMENDATION[recommendation];
  return (
    <span
      data-testid="job-recommendation"
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-sm font-semibold ${className}`}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </span>
  );
}
