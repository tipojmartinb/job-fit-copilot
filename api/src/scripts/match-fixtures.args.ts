import { parseArgs } from 'node:util';

export const DEFAULT_CANDIDATE = 'synthetic-alex';

export const USAGE =
  'Usage: npm run match:fixtures -- [fixture-name ...] [--candidate <label-or-id>] [--keep] [--details]';

export type MatchFixturesArgs =
  | {
      ok: true;
      fixtures: string[];
      candidate: string;
      keep: boolean;
      details: boolean;
    }
  | { ok: false; message: string };

/** Parses the CLI arguments of `npm run match:fixtures`; never echoes them. */
export function parseMatchFixturesArgs(argv: string[]): MatchFixturesArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        candidate: { type: 'string' },
        keep: { type: 'boolean' },
        details: { type: 'boolean' },
      },
    });
  } catch {
    return { ok: false, message: `Invalid arguments.\n${USAGE}` };
  }
  const candidate = parsed.values.candidate?.trim() ?? DEFAULT_CANDIDATE;
  if (candidate === '' || candidate.length > 80) {
    return {
      ok: false,
      message: `--candidate must be 1-80 characters.\n${USAGE}`,
    };
  }
  return {
    ok: true,
    fixtures: parsed.positionals,
    candidate,
    keep: parsed.values.keep ?? false,
    details: parsed.values.details ?? false,
  };
}
