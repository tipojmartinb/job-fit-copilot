import type { JobRequirements } from '../jobs/job-requirements.schema.js';
import { normalizeCountry } from './countries.js';
import {
  formatUtcOffset,
  offsetDistanceMinutes,
  parseTimezone,
} from './timezone.js';

export type FlagSeverity = 'blocker' | 'warning' | 'info';

export type FlagCode =
  | 'us_only'
  | 'work_authorization'
  | 'timezone_overlap'
  | 'timezone_unparsed'
  | 'candidate_profile_incomplete';

export interface Flag {
  code: FlagCode;
  severity: FlagSeverity;
  message: string;
  /** The job field (and its value) that triggered the flag. */
  source: string;
}

/** What the flags need to know about the candidate; null/empty means unknown. */
export interface CandidateAttributes {
  /** ISO-3166 alpha-2 of the country where the candidate lives. */
  countryCode: string | null;
  /** ISO-3166 alpha-2 of every country the candidate may work in. */
  authorizedCountries: readonly string[] | null;
  /** UTC offset of the candidate's time zone, in minutes (UTC-3 is -180). */
  utcOffsetMinutes: number | null;
}

type JobFlagInputs = Pick<
  JobRequirements,
  'location' | 'workAuthorization' | 'timezone'
>;

/** Differences (hours) between the job's time zone and the candidate's. */
const WARNING_HOURS = 4;
const INFO_HOURS = 2;

const MAX_QUOTE_CHARS = 200;

/** Quotes job text in a `source`; long text is cut so flags stay compact. */
function quote(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const shown =
    flat.length > MAX_QUOTE_CHARS ? `${flat.slice(0, MAX_QUOTE_CHARS)}…` : flat;
  return JSON.stringify(shown);
}

function candidateCountries(candidate: CandidateAttributes): Set<string> {
  const countries = new Set<string>();
  for (const code of [
    candidate.countryCode,
    ...(candidate.authorizedCountries ?? []),
  ]) {
    const normalized = code === null ? null : normalizeCountry(code);
    if (normalized !== null) countries.add(normalized);
  }
  return countries;
}

function incomplete(missing: string, rule: string, source: string): Flag {
  return {
    code: 'candidate_profile_incomplete',
    severity: 'info',
    message: `Cannot evaluate ${rule}: the candidate profile has no ${missing}.`,
    source,
  };
}

function usOnlyFlag(
  job: JobFlagInputs,
  countries: Set<string>,
): Flag | undefined {
  if (job.location.usOnly !== true) return undefined;
  const source =
    `location.usOnly: true` +
    (job.location.notes === null || job.location.notes.trim() === ''
      ? ''
      : `; location.notes: ${quote(job.location.notes)}`);
  if (countries.size === 0) {
    return incomplete('country or authorized countries', 'us_only', source);
  }
  if (countries.has('US')) return undefined;
  return {
    code: 'us_only',
    severity: 'blocker',
    message:
      'The role is restricted to candidates in the United States and the candidate is neither located nor authorized to work there.',
    source,
  };
}

function workAuthorizationFlag(
  job: JobFlagInputs,
  countries: Set<string>,
): Flag | undefined {
  const auth = job.workAuthorization;
  if (auth.required !== true) return undefined;
  const country = auth.country;
  const sponsorship = auth.sponsorshipOffered === true;
  const source =
    'workAuthorization.required: true' +
    `; workAuthorization.country: ${country === null ? 'null' : quote(country)}` +
    (sponsorship ? '; workAuthorization.sponsorshipOffered: true' : '');

  const required = country === null ? null : normalizeCountry(country);
  if (required === null) {
    return {
      code: 'work_authorization',
      severity: 'warning',
      message:
        country === null
          ? 'The posting requires work authorization but does not name the country; check it manually.'
          : 'The posting requires work authorization for a country that could not be recognized; check it manually.',
      source,
    };
  }
  if (countries.size === 0) {
    return incomplete(
      'country or authorized countries',
      'work_authorization',
      source,
    );
  }
  if (countries.has(required)) return undefined;
  return {
    code: 'work_authorization',
    severity: sponsorship ? 'warning' : 'blocker',
    message: sponsorship
      ? `The posting requires work authorization in ${required} and the candidate has none, but the employer offers sponsorship.`
      : `The posting requires work authorization in ${required} and the candidate has none.`,
    source,
  };
}

const formatHours = (minutes: number) =>
  String(Number((minutes / 60).toFixed(1)));

function timezoneFlag(
  job: JobFlagInputs,
  candidate: CandidateAttributes,
): Flag | undefined {
  const text = job.timezone;
  if (text === null || text.trim() === '') return undefined;
  const source = `timezone: ${quote(text)}`;

  const window = parseTimezone(text);
  if (window === null) {
    return {
      code: 'timezone_unparsed',
      severity: 'info',
      message: 'The required working hours could not be read as a time zone.',
      source,
    };
  }
  if (candidate.utcOffsetMinutes === null) {
    return incomplete('UTC offset (time zone)', 'timezone_overlap', source);
  }
  const distance = offsetDistanceMinutes(window, candidate.utcOffsetMinutes);
  if (distance < INFO_HOURS * 60) return undefined;
  const severity = distance >= WARNING_HOURS * 60 ? 'warning' : 'info';
  return {
    code: 'timezone_overlap',
    severity,
    message: `The required working hours are ${formatHours(distance)} hours away from the candidate's time zone (${formatUtcOffset(candidate.utcOffsetMinutes)}); daylight saving time is approximated.`,
    source,
  };
}

/**
 * Deterministic red flags for a job and a candidate. Pure: no LLM, no I/O, no
 * mutation, never throws on odd text (ADR-022). Rules, in output order:
 * `us_only`, `work_authorization`, then the time zone. When the job triggers a
 * rule the candidate profile cannot answer, a `candidate_profile_incomplete`
 * info flag takes the rule's place instead of a guess.
 */
export function computeFlags(
  job: JobFlagInputs,
  candidate: CandidateAttributes,
): Flag[] {
  const countries = candidateCountries(candidate);
  return [
    usOnlyFlag(job, countries),
    workAuthorizationFlag(job, countries),
    timezoneFlag(job, candidate),
  ].filter((flag): flag is Flag => flag !== undefined);
}
