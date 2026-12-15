import {
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { LlmError, type LlmErrorKind } from './llm.error.js';

/**
 * HTTP status per LlmError kind. invalid_request is a 502, not a 4xx: the
 * client's body already passed validation, so it signals a bad server-side
 * model configuration (for example a model name that returns 404, kind not_found).
 * invalid_output is a 502 too: the upstream model answered with data that
 * is not valid JSON or does not match the schema, even after a repair.
 */
export const LLM_ERROR_HTTP_STATUS: Record<LlmErrorKind, number> = {
  rate_limited: 429,
  unavailable: 502,
  invalid_request: 502,
  not_found: 502,
  empty_response: 502,
  invalid_output: 502,
  unknown: 500,
};

/** Turns an LlmError into a JSON response; its message never holds secrets. */
@Catch(LlmError)
export class LlmErrorFilter implements ExceptionFilter<LlmError> {
  catch(error: LlmError, host: ArgumentsHost): void {
    const statusCode = LLM_ERROR_HTTP_STATUS[error.kind];
    host.switchToHttp().getResponse<Response>().status(statusCode).json({
      statusCode,
      error: 'llm_error',
      kind: error.kind,
      message: error.message,
    });
  }
}
