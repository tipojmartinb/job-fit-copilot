/**
 * Country names as job postings write them, mapped to ISO-3166 alpha-2.
 * The table is deliberately small: the posting's `workAuthorization.country`
 * is free text from an LLM, and anything not recognized here is reported as
 * unknown by the flags instead of being guessed (ADR-022).
 */
const COUNTRY_NAMES: Record<string, string> = {
  'united states': 'US',
  'united states of america': 'US',
  usa: 'US',
  america: 'US',
  argentina: 'AR',
  arg: 'AR',
  mexico: 'MX',
  mex: 'MX',
  brazil: 'BR',
  brasil: 'BR',
  bra: 'BR',
  chile: 'CL',
  chl: 'CL',
  colombia: 'CO',
  col: 'CO',
  uruguay: 'UY',
  ury: 'UY',
  paraguay: 'PY',
  peru: 'PE',
  per: 'PE',
  ecuador: 'EC',
  bolivia: 'BO',
  venezuela: 'VE',
  panama: 'PA',
  'costa rica': 'CR',
  guatemala: 'GT',
  'dominican republic': 'DO',
  canada: 'CA',
  can: 'CA',
  uk: 'GB',
  'united kingdom': 'GB',
  'great britain': 'GB',
  england: 'GB',
  spain: 'ES',
  espana: 'ES',
  esp: 'ES',
  portugal: 'PT',
  germany: 'DE',
  deutschland: 'DE',
  france: 'FR',
  italy: 'IT',
  ireland: 'IE',
  netherlands: 'NL',
  poland: 'PL',
  india: 'IN',
  australia: 'AU',
};

const MAX_INPUT_CHARS = 200;

/**
 * Returns the ISO-3166 alpha-2 code for a country written as a code
 * ("US", "ar"), a common name ("United States", "Argentina", "México") or a
 * common alias ("USA", "U.S.", "UK"); null when it cannot tell. Never throws.
 */
export function normalizeCountry(text: string): string | null {
  const key = text
    .slice(0, MAX_INPUT_CHARS)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the /, '');
  const named = COUNTRY_NAMES[key];
  if (named !== undefined) return named;
  return /^[a-z]{2}$/.test(key) ? key.toUpperCase() : null;
}
