import type { CvRequestBody } from './api';

/**
 * The Profile form: limits that mirror `POST /profile/cv`
 * (`api/src/profile/profile.controller.ts`, `profile-attributes.ts`) and the
 * helpers that turn the form into a request. Pure functions, no I/O. Error
 * messages never include what the user typed (terms are personal data).
 */

export const LABEL_MAX_CHARS = 80;
export const CV_MIN_CHARS = 200;
export const CV_MAX_CHARS = 30000;
export const TERMS_MAX = 20;
export const TERM_MAX_CHARS = 200;
export const AUTHORIZED_MAX = 30;

export interface ProfileFormValues {
  label: string;
  text: string;
  terms: readonly string[];
  /** Two letters, or empty when not set. */
  country: string;
  authorized: readonly string[];
  /** UTC offset in minutes as the select's value; empty when not set. */
  utcOffset: string;
}

export interface FieldCheck {
  valid: boolean;
  message: string;
}

/** The label becomes the candidate's name in the app. */
export function checkLabel(label: string): FieldCheck {
  const value = label.trim();
  if (value === '') {
    return { valid: false, message: 'A label is required, for example "me".' };
  }
  if (value.length > LABEL_MAX_CHARS) {
    return {
      valid: false,
      message: `Use at most ${LABEL_MAX_CHARS} characters.`,
    };
  }
  if (!/^[a-z0-9-]+$/.test(value)) {
    return {
      valid: false,
      message: 'Use only lowercase letters (a-z), digits and hyphens.',
    };
  }
  if (value.startsWith('-') || value.endsWith('-')) {
    return {
      valid: false,
      message: 'Start and end with a letter or a digit.',
    };
  }
  return { valid: true, message: '' };
}

export type CvTextProblem = 'empty' | 'too_short' | 'too_long';

export interface CvTextCheck {
  /** Length after trimming, like the API counts it. */
  length: number;
  valid: boolean;
  problem: CvTextProblem | null;
  message: string;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

export function checkCvText(text: string): CvTextCheck {
  const length = text.trim().length;
  if (length === 0) {
    return {
      length,
      valid: false,
      problem: 'empty',
      message: 'Paste your CV text or pick a file.',
    };
  }
  if (length < CV_MIN_CHARS) {
    return {
      length,
      valid: false,
      problem: 'too_short',
      message: `Too short: add ${plural(CV_MIN_CHARS - length, 'more character')} (minimum ${CV_MIN_CHARS}).`,
    };
  }
  if (length > CV_MAX_CHARS) {
    return {
      length,
      valid: false,
      problem: 'too_long',
      message: `Too long: remove ${plural(length - CV_MAX_CHARS, 'character')} (maximum ${CV_MAX_CHARS}).`,
    };
  }
  return { length, valid: true, problem: null, message: '' };
}

/** Lowercase, accent-free form used to detect duplicates (like the redactor). */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export function addTerm(
  terms: readonly string[],
  input: string,
): { terms: string[]; error: string | null } {
  const term = input.trim();
  const current = [...terms];
  if (term === '') return { terms: current, error: null };
  if (term.length > TERM_MAX_CHARS) {
    return {
      terms: current,
      error: `A term can have at most ${TERM_MAX_CHARS} characters.`,
    };
  }
  if (current.length >= TERMS_MAX) {
    return {
      terms: current,
      error: `You can add at most ${TERMS_MAX} terms.`,
    };
  }
  if (current.some((existing) => fold(existing) === fold(term))) {
    return { terms: current, error: 'That term is already in the list.' };
  }
  return { terms: [...current, term], error: null };
}

export function addCountry(
  countries: readonly string[],
  input: string,
): { countries: string[]; error: string | null } {
  const code = input.trim();
  const current = [...countries];
  if (code === '') return { countries: current, error: null };
  if (!/^[A-Za-z]{2}$/.test(code)) {
    return {
      countries: current,
      error: 'Use a country code of exactly two letters, for example AR.',
    };
  }
  const upper = code.toUpperCase();
  if (current.includes(upper)) return { countries: current, error: null };
  if (current.length >= AUTHORIZED_MAX) {
    return {
      countries: current,
      error: `You can add at most ${AUTHORIZED_MAX} countries.`,
    };
  }
  return { countries: [...current, upper], error: null };
}

/** The country field: two letters or empty. */
export function checkCountry(country: string): FieldCheck {
  const value = country.trim();
  if (value === '' || /^[A-Za-z]{2}$/.test(value)) {
    return { valid: true, message: '' };
  }
  return {
    valid: false,
    message: 'Use a country code of exactly two letters, for example AR.',
  };
}

/** `-180` -> `UTC-3`, `330` -> `UTC+5:30`, `0` -> `UTC±0`. */
export function formatUtcOffset(minutes: number): string {
  if (minutes === 0) return 'UTC±0';
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return `UTC${sign}${hours}${rest === 0 ? '' : `:${String(rest).padStart(2, '0')}`}`;
}

/** Whole hours from UTC-12 to UTC+14 plus the half and quarter-hour zones in use. */
const EXTRA_OFFSETS = [-570, -210, 210, 270, 330, 345, 390, 525, 570, 630, 765];

export const UTC_OFFSET_OPTIONS: ReadonlyArray<{
  minutes: number;
  label: string;
}> = [
  ...Array.from({ length: 27 }, (_, i) => (i - 12) * 60),
  ...EXTRA_OFFSETS,
]
  .sort((a, b) => a - b)
  .map((minutes) => ({ minutes, label: formatUtcOffset(minutes) }));

/** The request for both preview and save: explicit attributes, like the form. */
export function buildCvRequest(values: ProfileFormValues): CvRequestBody {
  const country = values.country.trim();
  return {
    label: values.label.trim(),
    text: values.text.trim(),
    redactTerms: [...values.terms],
    profile: {
      countryCode: country === '' ? null : country.toUpperCase(),
      authorizedCountries: [...values.authorized],
      utcOffsetMinutes: values.utcOffset === '' ? null : Number(values.utcOffset),
    },
  };
}

/**
 * Identifies what a review covers: the text and the terms (what the preview
 * returns depends on nothing else). A review is valid only while this key is
 * unchanged.
 */
export function reviewKey(values: ProfileFormValues): string {
  return JSON.stringify([values.text.trim(), [...values.terms]]);
}
