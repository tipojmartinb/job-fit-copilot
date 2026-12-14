/**
 * Best-effort removal of personal data from CV text before anything is sent
 * to an LLM provider (ADR-020). Pure and deterministic: no I/O, no logging.
 *
 * Detected: emails, URLs (including profile links without a scheme), phone
 * numbers in common formats, and every caller-supplied term (name, street
 * address, license or ID number), matched case- and accent-insensitively.
 * Regex redaction cannot be exhaustive: the limits are documented in ADR-020.
 */

export interface RedactionCounts {
  email: number;
  phone: number;
  url: number;
  term: number;
}

export interface RedactionResult {
  /** The text with every detected value replaced by a placeholder. */
  text: string;
  /** How many values of each type were replaced; never the values. */
  counts: RedactionCounts;
}

export interface RedactOptions {
  /** Free-form strings to remove (names, addresses, license numbers). */
  terms?: readonly string[];
}

type SpanType = keyof RedactionCounts;

interface Span {
  start: number;
  end: number;
  type: SpanType;
}

const PLACEHOLDER: Record<SpanType, string> = {
  email: '[EMAIL]',
  phone: '[PHONE]',
  url: '[URL]',
  term: '[REDACTED]',
};

/** When spans overlap they merge and the lowest rank names the placeholder. */
const RANK: Record<SpanType, number> = { email: 0, url: 1, phone: 2, term: 3 };

const PLACEHOLDER_PATTERN = /\[(?:EMAIL|PHONE|URL|REDACTED)\]/g;

const EMAIL_PATTERN =
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

/** Characters that may end a URL; trailing punctuation is left outside it. */
const URL_TAIL = String.raw`[^\s<>"'.,;:!?)\]]`;
const URL_REST = String.raw`[^\s<>"']*`;

/**
 * Top-level domains recognized for URLs without a scheme. The list is
 * short and case-sensitive on purpose: "Node.js", "Vue.js" and "ASP.NET"
 * must survive.
 */
const BARE_TLDS =
  'com|net|org|dev|app|edu|gov|info|blog|tech|xyz|me|co|ar|br|mx|cl|uk|us|ca|au|fr|de|es';

const URL_PATTERN = new RegExp(
  [
    // With a scheme.
    String.raw`(?<![\p{L}\p{N}])(?:https?|ftp):\/\/${URL_REST}${URL_TAIL}`,
    // "www." hosts.
    String.raw`(?<![\p{L}\p{N}.@])www\.[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*(?:\/(?:${URL_REST}${URL_TAIL})?)?`,
    // Bare domains with a known top-level domain, such as github.com/jane.
    String.raw`(?<![\p{L}\p{N}.@/-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:${BARE_TLDS})(?![\p{L}\p{N}-])(?:\/(?:${URL_REST}${URL_TAIL})?)?`,
  ].join('|'),
  'gu',
);

/**
 * Candidate phone numbers: digit groups joined by one space, dot or dash,
 * with an optional leading "+" and an optional "(area)" group. The pieces are
 * unambiguous, so matching stays linear. `isPhone` then rejects the
 * candidates that are really dates, year ranges, versions or plain numbers.
 */
const PHONE_CANDIDATE_PATTERN =
  /(?<![\p{L}\p{N}])(?:\+ ?)?(?:\(\d{1,5}\)[ .-]?)?\d+(?:[ .-]\(?\d+\)?)*(?![\p{L}\p{N}])/gu;

const YEAR = /^(?:19|20)\d{2}$/;
const DATE_DAY_FIRST = /^\d{1,2}[-./ ]\d{1,2}[-./ ](?:19|20)\d{2}$/;
const DATE_YEAR_FIRST = /^(?:19|20)\d{2}[-./ ]\d{1,2}[-./ ]\d{1,2}$/;

function isPhone(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (DATE_DAY_FIRST.test(candidate) || DATE_YEAR_FIRST.test(candidate)) {
    return false;
  }
  const groups = candidate.match(/\d+/g) ?? [];
  const marked = /[+(]/.test(candidate);
  // Year ranges and lists of years ("2021-2025", "2019 2020 2021").
  if (!marked && groups.filter((group) => YEAR.test(group)).length >= 2) {
    return false;
  }
  if (/^\d+$/.test(candidate)) return digits.length >= 9;
  // Dots alone separate decimals and versions: ask for a long phone-like run.
  if (/^[\d.]+$/.test(candidate)) {
    return digits.length >= 10 && groups.length >= 3;
  }
  return true;
}

function matchSpans(
  text: string,
  pattern: RegExp,
  type: SpanType,
  accept: (value: string) => boolean = () => true,
): Span[] {
  const spans: Span[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[0].length > 0 && accept(match[0])) {
      spans.push({
        start: match.index,
        end: match.index + match[0].length,
        type,
      });
    }
  }
  return spans;
}

interface FoldedText {
  folded: string;
  /** Offsets in the original text of each UTF-16 unit of `folded`. */
  starts: number[];
  ends: number[];
}

/** Lowercases and strips accents, remembering where each unit came from. */
function fold(text: string): FoldedText {
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of text) {
    const piece = char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let i = 0; i < piece.length; i++) {
      starts.push(offset);
      ends.push(offset + char.length);
    }
    folded += piece;
    offset += char.length;
  }
  return { folded, starts, ends };
}

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function termPattern(term: string): RegExp | undefined {
  const folded = fold(term.trim()).folded.replace(/\s+/g, ' ');
  if (folded === '') return undefined;
  const body = folded
    .split(' ')
    .map(escapeRegExp)
    .join(String.raw`\s+`);
  const first = folded[0]!;
  const last = folded[folded.length - 1]!;
  const isWord = (char: string) => /[\p{L}\p{N}]/u.test(char);
  const before = isWord(first) ? String.raw`(?<![\p{L}\p{N}])` : '';
  const after = isWord(last) ? String.raw`(?![\p{L}\p{N}])` : '';
  return new RegExp(`${before}${body}${after}`, 'gu');
}

function termSpans(text: string, terms: readonly string[]): Span[] {
  const patterns = terms
    .map(termPattern)
    .filter((pattern): pattern is RegExp => pattern !== undefined);
  if (patterns.length === 0) return [];
  const { folded, starts, ends } = fold(text);
  const spans: Span[] = [];
  for (const pattern of patterns) {
    for (const match of folded.matchAll(pattern)) {
      const first = match.index;
      const last = match.index + match[0].length - 1;
      spans.push({ start: starts[first]!, end: ends[last]!, type: 'term' });
    }
  }
  return spans;
}

/** Merges overlapping spans; the best-ranked type of the group wins. */
function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      if (RANK[span.type] < RANK[last.type]) last.type = span.type;
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

/**
 * Replaces emails, URLs, phone numbers and the given terms with placeholders.
 * Detection runs on the original text, so a placeholder is never scanned
 * again and redacting twice gives the same result.
 */
export function redact(
  text: string,
  options: RedactOptions = {},
): RedactionResult {
  const counts: RedactionCounts = { email: 0, phone: 0, url: 0, term: 0 };
  const protectedSpans = matchSpans(text, PLACEHOLDER_PATTERN, 'term');
  const detected = [
    ...matchSpans(text, EMAIL_PATTERN, 'email'),
    ...matchSpans(text, URL_PATTERN, 'url'),
    ...matchSpans(text, PHONE_CANDIDATE_PATTERN, 'phone', isPhone),
    ...termSpans(text, options.terms ?? []),
  ].filter(
    (span) =>
      !protectedSpans.some(
        (kept) => span.start < kept.end && kept.start < span.end,
      ),
  );

  let result = '';
  let cursor = 0;
  for (const span of mergeSpans(detected)) {
    result += text.slice(cursor, span.start) + PLACEHOLDER[span.type];
    counts[span.type]++;
    cursor = span.end;
  }
  result += text.slice(cursor);
  return { text: result, counts };
}
