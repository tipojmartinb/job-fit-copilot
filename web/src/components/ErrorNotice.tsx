import type { ReactNode } from 'react';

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
      className="rounded-lg border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
    >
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
  );
}
