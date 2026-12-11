import type { JobRequirements } from './job-requirements.schema.js';

/**
 * Normalizes text for the grounding comparison: Unicode compatibility form,
 * typographic quotes and dashes to ASCII, lowercase, collapsed whitespace.
 */
export function normalizeForGrounding(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐‑‒–—―]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export interface GroundingResult {
  requirements: JobRequirements;
  droppedUngrounded: number;
}

/**
 * Keeps only the requirements whose `quote` really appears in the posting
 * (ADR-017). A quote the model invented is a hallucination signal, so that
 * requirement is dropped and counted. The input is not mutated.
 */
export function groundRequirements(
  extracted: JobRequirements,
  posting: string,
): GroundingResult {
  const haystack = normalizeForGrounding(posting);
  const grounded = extracted.requirements.filter((requirement) => {
    const quote = normalizeForGrounding(requirement.quote);
    return quote !== '' && haystack.includes(quote);
  });
  return {
    requirements: { ...extracted, requirements: grounded },
    droppedUngrounded: extracted.requirements.length - grounded.length,
  };
}
