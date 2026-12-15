import type { ReactNode } from 'react';
import { tone } from './ui';

interface ErrorNoticeProps {
  message: string;
  details?: readonly string[];
  children?: ReactNode;
}

/** An error with optional detail lines and actions; announced immediately. */
export function ErrorNotice({ message, details = [], children }: ErrorNoticeProps) {
  return (
    <div
      role="alert"
      className={`flex gap-3 rounded-2xl border p-4 sm:p-5 ${tone.red}`}
    >
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-sm font-bold text-white"
      >
        !
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{message}</p>
        {details.length > 0 ? (
          <ul className="mt-1 list-inside list-disc text-sm">
            {details.map((detail, position) => (
              <li key={position}>{detail}</li>
            ))}
          </ul>
        ) : null}
        {children}
      </div>
    </div>
  );
}
