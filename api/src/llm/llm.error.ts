export type LlmErrorKind =
  | 'rate_limited'
  | 'unavailable'
  | 'invalid_request'
  | 'empty_response'
  | 'unknown';

/**
 * Failure of an LLM call. The message is built from the kind and the HTTP
 * status only and never includes the provider's raw text, so it cannot leak
 * the API key. The original error is intentionally not attached as `cause`.
 */
export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}
