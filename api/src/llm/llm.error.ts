export type LlmErrorKind =
  | 'rate_limited'
  | 'unavailable'
  | 'invalid_request'
  | 'empty_response'
  | 'invalid_output'
  | 'unknown';

/**
 * Failure of an LLM call. The message is built from the operation, the model
 * name (not secret), the kind and the HTTP status only and never includes the
 * provider's raw text, so it cannot leak the API key. `invalid_output` means the
 * model answered but its output was not valid JSON or did not match the schema. The original error is intentionally not attached as `cause`.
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
