/**
 * Reads a time zone requirement written as free text ("EST business hours",
 * "UTC-3", "Mexico City") into a UTC offset window, in minutes. Deterministic
 * and table driven: no LLM (ADR-022).
 *
 * Documented approximations:
 * - Daylight saving time is NOT modeled. Ambiguous names ("ET", "Eastern
 *   Time", "CT", "PT", ...) use STANDARD time; "EDT", "CDT", "MDT", "PDT" and
 *   "... Daylight Time" use daylight time. The error is at most one hour,
 *   below the thresholds that matter (flags start at 2 hours).
 * - "CST" means US Central Standard Time, not China or Cuba Standard Time.
 *   "IST" and "BST" are ambiguous and therefore not in the table (the caller
 *   reports the text as unparsed).
 * - Several zones in one text ("EST to PST", "UTC-5 or UTC-3") form a window
 *   from the westernmost to the easternmost offset; a candidate inside the
 *   window is at distance 0 (see {@link offsetDistanceMinutes}).
 * - Abbreviations are matched in UPPER CASE only ("EST", not "est"), so words
 *   such as "best" or "forest" never match.
 */

export interface TimezoneWindow {
  /** Westernmost UTC offset mentioned, in minutes (UTC-5 is -300). */
  minOffsetMinutes: number;
  /** Easternmost UTC offset mentioned, in minutes. */
  maxOffsetMinutes: number;
}

/** Inputs longer than this are cut: a time zone is a short phrase. */
const MAX_INPUT_CHARS = 1000;

/** Case-insensitive phrases, longest and most specific first. */
const NAMES: [RegExp, number][] = [];

const US_ZONES: [string, number][] = [
  ['eastern', -300],
  ['central', -360],
  ['mountain', -420],
  ['pacific', -480],
];

// "Central European Time" must be read before "Central Time".
NAMES.push(
  [/\bcentral european summer time\b/gi, 120],
  [/\bcentral european (?:standard )?time\b/gi, 60],
  [/\beastern european (?:summer )?time\b/gi, 120],
);
for (const [zone, standard] of US_ZONES) {
  NAMES.push(
    [new RegExp(`\\b${zone} daylight time\\b`, 'gi'), standard + 60],
    [new RegExp(`\\b${zone} standard time\\b`, 'gi'), standard],
    [new RegExp(`\\b${zone} time\\b`, 'gi'), standard],
    [new RegExp(`\\bu\\.?s\\.? ${zone}\\b`, 'gi'), standard],
  );
}
NAMES.push(
  [/\bmexico city\b/gi, -360],
  [/\bbuenos aires\b/gi, -180],
  [/\bargentina time\b/gi, -180],
  [/\bbrasilia\b/gi, -180],
  [/\bsao paulo\b/gi, -180],
  [/\bbogota\b/gi, -300],
);

/** Case-sensitive abbreviations (standard time unless the name says daylight). */
const ABBREVIATIONS: Record<string, number> = {
  EST: -300,
  EDT: -240,
  ET: -300,
  CST: -360,
  CDT: -300,
  CT: -360,
  MST: -420,
  MDT: -360,
  MT: -420,
  PST: -480,
  PDT: -420,
  PT: -480,
  CET: 60,
  CEST: 120,
  EET: 120,
  EEST: 180,
  WET: 0,
  ART: -180,
  BRT: -180,
};
const ABBREVIATION_PATTERN = new RegExp(
  `\\b(${Object.keys(ABBREVIATIONS).join('|')})\\b`,
  'g',
);

/** "UTC-3", "GMT+05:30", "UTC +0530", with an ASCII or Unicode minus. */
const NUMERIC_OFFSET =
  /\b(?:utc|gmt)\s*([+\-\u2212\u2013])\s*(\d{1,2})(?::?(\d{2}))?(?!\d)/gi;
const BARE_UTC = /\b(?:utc|gmt)\b/gi;

const MIN_OFFSET = -12 * 60;
const MAX_OFFSET = 14 * 60;

/**
 * Finds every offset mentioned in `text` and returns the window they span, or
 * null when none is recognized. Never throws.
 */
export function parseTimezone(text: string): TimezoneWindow | null {
  let rest = text
    .slice(0, MAX_INPUT_CHARS)
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  const found: number[] = [];

  // Numeric offsets first. An out-of-range one ("UTC+99") is consumed and
  // dropped so that it is not read again as plain "UTC".
  rest = rest.replace(
    NUMERIC_OFFSET,
    (_match, sign: string, hours: string, minutes: string | undefined) => {
      const total = Number(hours) * 60 + Number(minutes ?? 0);
      const offset = sign === '+' ? total : -total;
      if (
        Number(minutes ?? 0) < 60 &&
        offset >= MIN_OFFSET &&
        offset <= MAX_OFFSET
      ) {
        found.push(offset);
      }
      return ' ';
    },
  );
  for (const [pattern, offset] of NAMES) {
    rest = rest.replace(pattern, () => {
      found.push(offset);
      return ' ';
    });
  }
  rest = rest.replace(ABBREVIATION_PATTERN, (abbreviation) => {
    found.push(ABBREVIATIONS[abbreviation]!);
    return ' ';
  });
  rest = rest.replace(BARE_UTC, () => {
    found.push(0);
    return ' ';
  });

  if (found.length === 0) return null;
  return {
    minOffsetMinutes: Math.min(...found),
    maxOffsetMinutes: Math.max(...found),
  };
}

/**
 * Distance in minutes between a candidate's UTC offset and the window a job
 * asks for: 0 inside the window, otherwise the distance to its nearest edge.
 */
export function offsetDistanceMinutes(
  window: TimezoneWindow,
  candidateOffsetMinutes: number,
): number {
  if (candidateOffsetMinutes < window.minOffsetMinutes) {
    return window.minOffsetMinutes - candidateOffsetMinutes;
  }
  if (candidateOffsetMinutes > window.maxOffsetMinutes) {
    return candidateOffsetMinutes - window.maxOffsetMinutes;
  }
  return 0;
}

/** "UTC-03:00", "UTC+05:30", "UTC+00:00". */
export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}
