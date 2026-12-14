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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-medium ${className}`}
    >
      <span aria-hidden="true">{icon}</span>
      {children}
    </span>
  );
}

const GREEN =
  'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200';
const AMBER =
  'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200';
const RED =
  'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200';
const BLUE =
  'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200';

const VERDICT: Record<Verdict, { label: string; icon: string; className: string }> = {
  covered: { label: 'Covered', icon: '✓', className: GREEN },
  partial: { label: 'Partial', icon: '◐', className: AMBER },
  missing: { label: 'Missing', icon: '✕', className: RED },
};

const SEVERITY: Record<Severity, { label: string; icon: string; className: string }> = {
  blocker: { label: 'Blocker', icon: '✕', className: RED },
  warning: { label: 'Warning', icon: '▲', className: AMBER },
  info: { label: 'Info', icon: 'ℹ', className: BLUE },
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
      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-lg font-semibold ${className}`}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </span>
  );
}
