import { parseArgs } from 'node:util';
import {
  profileAttributesSchema,
  type ProfileAttributesInput,
} from '../profile/profile-attributes.js';

export const USAGE =
  'Usage: npm run ingest:cv -- <path-to-text-file> --label <label> [--redact "term" ...] [--country <ISO2>] [--authorized <ISO2> ...] [--utc-offset-minutes <n>]';

export type IngestArgs =
  | {
      ok: true;
      file: string;
      label: string;
      redactTerms: string[];
      /** Candidate attributes for the flags; absent when none was given. */
      profile?: ProfileAttributesInput;
    }
  | { ok: false; message: string };

const fail = (reason: string): IngestArgs => ({
  ok: false,
  message: `${reason}\n${USAGE}`,
});

/**
 * `parseArgs` refuses an option value that starts with a dash, so
 * `--utc-offset-minutes -180` is rewritten as `--utc-offset-minutes=-180`.
 */
function joinNegativeOffset(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const next = argv[i + 1];
    if (argv[i] === '--utc-offset-minutes' && next !== undefined) {
      out.push(`--utc-offset-minutes=${next}`);
      i++;
    } else {
      out.push(argv[i]!);
    }
  }
  return out;
}

/**
 * Parses the CLI arguments with the same limits as `POST /profile/cv`. Error
 * messages name the problem, never the values (terms are personal data).
 */
export function parseIngestArgs(argv: string[]): IngestArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: joinNegativeOffset(argv),
      allowPositionals: true,
      options: {
        label: { type: 'string' },
        redact: { type: 'string', multiple: true },
        country: { type: 'string' },
        authorized: { type: 'string', multiple: true },
        'utc-offset-minutes': { type: 'string' },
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

  const rawOffset = values['utc-offset-minutes']?.trim();
  if (rawOffset !== undefined && !/^[+-]?\d{1,4}$/.test(rawOffset)) {
    return fail('--utc-offset-minutes must be an integer number of minutes.');
  }
  const attributes = profileAttributesSchema.safeParse({
    ...(values.country === undefined ? {} : { countryCode: values.country }),
    ...(values.authorized === undefined
      ? {}
      : { authorizedCountries: values.authorized }),
    ...(rawOffset === undefined ? {} : { utcOffsetMinutes: Number(rawOffset) }),
  });
  if (!attributes.success) {
    return fail(
      'Invalid candidate attributes: use two-letter ISO country codes and an offset between -720 and 840 minutes.',
    );
  }
  const profile = Object.fromEntries(
    Object.entries(attributes.data).filter(([, value]) => value !== undefined),
  ) as ProfileAttributesInput;
  return {
    ok: true,
    file: positionals[0]!,
    label,
    redactTerms,
    ...(Object.keys(profile).length > 0 ? { profile } : {}),
  };
}
