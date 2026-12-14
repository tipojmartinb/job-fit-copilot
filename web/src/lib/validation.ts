/** The API trims the posting and accepts 200–20000 characters. */
export const POSTING_MIN_CHARS = 200;
export const POSTING_MAX_CHARS = 20000;

export type PostingProblem = 'empty' | 'too_short' | 'too_long';

export interface PostingCheck {
  /** Length after trimming, like the API counts it. */
  length: number;
  valid: boolean;
  problem: PostingProblem | null;
  message: string;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

export function checkPosting(text: string): PostingCheck {
  const length = text.trim().length;
  if (length === 0) {
    return {
      length,
      valid: false,
      problem: 'empty',
      message: 'Paste the job posting to analyze.',
    };
  }
  if (length < POSTING_MIN_CHARS) {
    return {
      length,
      valid: false,
      problem: 'too_short',
      message: `Too short: add ${plural(POSTING_MIN_CHARS - length, 'more character')} (minimum ${POSTING_MIN_CHARS}).`,
    };
  }
  if (length > POSTING_MAX_CHARS) {
    return {
      length,
      valid: false,
      problem: 'too_long',
      message: `Too long: remove ${plural(length - POSTING_MAX_CHARS, 'character')} (maximum ${POSTING_MAX_CHARS}).`,
    };
  }
  return { length, valid: true, problem: null, message: '' };
}
