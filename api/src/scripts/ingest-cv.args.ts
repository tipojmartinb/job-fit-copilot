import { parseArgs } from 'node:util';

export const USAGE =
  'Usage: npm run ingest:cv -- <path-to-text-file> --label <label> [--redact "term" ...]';

export type IngestArgs =
  | { ok: true; file: string; label: string; redactTerms: string[] }
  | { ok: false; message: string };

const fail = (reason: string): IngestArgs => ({
  ok: false,
  message: `${reason}\n${USAGE}`,
});

/**
 * Parses the CLI arguments with the same limits as `POST /profile/cv`. Error
 * messages name the problem, never the values (terms are personal data).
 */
export function parseIngestArgs(argv: string[]): IngestArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        label: { type: 'string' },
        redact: { type: 'string', multiple: true },
      },
    });
  } catch {
    return fail('Invalid arguments.');
  }
  const { positionals, values } = parsed;
  if (positionals.length !== 1) {
    return fail('Give exactly one path to a text file.');
  }
  const label = values.label?.trim() ?? '';
  if (label === '' || label.length > 80) {
    return fail('--label is required and must be 1-80 characters.');
  }
  const redactTerms = (values.redact ?? []).map((term) => term.trim());
  if (
    redactTerms.length > 20 ||
    redactTerms.some((term) => term === '' || term.length > 200)
  ) {
    return fail('Use at most 20 --redact terms of 1-200 characters each.');
  }
  return { ok: true, file: positionals[0]!, label, redactTerms };
}
