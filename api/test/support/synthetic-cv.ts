import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The synthetic CV of a fictional candidate (test/fixtures/cv). Every value
 * below is invented; nothing comes from a real person. Tests use these
 * strings to prove they never reach the LLM or the database.
 */
export const SYNTHETIC_CV_TEXT = readFileSync(
  join(import.meta.dirname, '../fixtures/cv/synthetic-cv.txt'),
  'utf8',
);

/** Free-form terms the caller asks to redact (name, address, license). */
export const SYNTHETIC_REDACT_TERMS = [
  'Alex Example',
  'Calle Ficticia 4321',
  'LIC-0000-FAKE-99',
];

/** Every synthetic PII string that must never survive redaction. */
export const SYNTHETIC_PII = [
  'alex.example@example.com',
  '+54 9 11 5555-0142',
  '(011) 5555-0199',
  'Calle Ficticia 4321',
  'https://www.linkedin.com/in/alex-example-fake',
  'github.com/alex-example-fake',
  'LIC-0000-FAKE-99',
  'Alex Example',
  'ALEX EXAMPLE',
  'alex-example-fake',
];
