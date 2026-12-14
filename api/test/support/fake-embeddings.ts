import { EMBEDDING_DIMENSIONS } from '../../src/profile/evidence.entity.js';

/** FNV-1a, 32 bits: a stable hash that does not depend on the platform. */
function hash(word: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) {
    value ^= word.charCodeAt(i);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/**
 * Deterministic stand-in for a Gemini embedding: a bag of hashed words
 * (3072 dimensions, L2-normalized). Identical texts give identical vectors and
 * texts that share words are closer in cosine distance, so search order is
 * predictable without any network call.
 */
export function fakeEmbedding(text: string): number[] {
  const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    vector[hash(word) % EMBEDDING_DIMENSIONS]! += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm === 0 ? vector : vector.map((value) => value / norm);
}
