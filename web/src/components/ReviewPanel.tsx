import type { CvPreview } from '@/lib/schemas';
import { subHeading, tone } from './ui';

const count = (n: number, singular: string, plural = `${singular}s`) =>
  `${n} ${n === 1 ? singular : plural}`;

/** What the preview returned: exactly what will be stored and sent to Gemini. */
export function ReviewPanel({
  preview,
  headingId,
}: {
  preview: CvPreview;
  headingId: string;
}) {
  const { redactions } = preview;
  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-2xl border border-violet-200 bg-white/60 p-4 sm:p-5 dark:border-white/15 dark:bg-black/20"
    >
      <h3 id={headingId} className={subHeading}>
        Review before saving
      </h3>
      <p
        className={`flex items-start gap-3 rounded-xl border p-3.5 text-sm font-medium ${tone.violet}`}
      >
        <span aria-hidden="true">ℹ</span>
        <span>
          This is exactly what will be stored and sent to Gemini to compute
          embeddings. On the free tier, Google may use submitted content to
          improve its models. Nothing is saved until you press Save profile.
        </span>
      </p>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-semibold text-zinc-900 dark:text-white">
          Removed from the text
        </dt>
        <dd className="text-zinc-700 dark:text-zinc-200">
          {count(redactions.email, 'email')},{' '}
          {count(redactions.phone, 'phone number')},{' '}
          {count(redactions.url, 'link')},{' '}
          {count(redactions.term, 'hidden term')}
        </dd>
        <dt className="font-semibold text-zinc-900 dark:text-white">
          Will be stored as
        </dt>
        <dd className="text-zinc-700 dark:text-zinc-200">
          {count(preview.chunkCount, 'evidence chunk')}
        </dd>
      </dl>
      <pre
        role="region"
        aria-label="Redacted CV text"
        tabIndex={0}
        className="max-h-96 overflow-auto rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-zinc-900 dark:border-white/10 dark:bg-black/30 dark:text-zinc-100"
      >
        {preview.redactedText}
      </pre>
      <p className="text-sm text-zinc-700 dark:text-zinc-200">
        Look for names, addresses or numbers that are still there. If you find
        any, add them to the terms to hide and review again.
      </p>
    </section>
  );
}
