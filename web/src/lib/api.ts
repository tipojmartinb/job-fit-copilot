import { z } from 'zod';
import {
  candidateListSchema,
  createdJobSchema,
  jobListSchema,
  matchResultSchema,
  storedJobSchema,
} from './schemas';

export const DEFAULT_API_URL = 'http://localhost:3001';

/**
 * The API base URL: `NEXT_PUBLIC_API_URL` or the local default, without
 * trailing slashes. `NEXT_PUBLIC_*` values are inlined into the browser
 * bundle, so this is a URL, never a secret.
 */
export function normalizeBaseUrl(value: string | undefined): string {
  const url = value && value.trim() !== '' ? value.trim() : DEFAULT_API_URL;
  return url.replace(/\/+$/, '');
}

// Must be a literal `process.env.NEXT_PUBLIC_*` access so Next.js can inline it.
export const API_URL = normalizeBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export type ApiErrorKind =
  | 'validation' // 400
  | 'not_found' // 404
  | 'rate_limited' // 429
  | 'llm_error' // 502 (and 500) with { error: 'llm_error' }
  | 'server' // any other status
  | 'network' // fetch failed: API down, CORS, offline
  | 'aborted' // the user cancelled
  | 'invalid_response'; // the answer did not match the expected schema

/** Every failure of the client, with a message that is safe to show. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  /** Field messages or the API's own message, for display under `message`. */
  readonly details: string[];
  /** The LLM failure kind (`invalid_output`, `unavailable`, ...). */
  readonly llmKind?: string;

  constructor(
    kind: ApiErrorKind,
    message: string,
    options: { status?: number; details?: string[]; llmKind?: string } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = options.status;
    this.details = options.details ?? [];
    this.llmKind = options.llmKind;
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  baseUrl?: string;
  /** Injectable for tests; defaults to the global `fetch`. */
  fetch?: FetchLike;
}

export interface ApiClient {
  readonly baseUrl: string;
  listCandidates(signal?: AbortSignal): Promise<z.infer<typeof candidateListSchema>>;
  listJobs(signal?: AbortSignal): Promise<z.infer<typeof jobListSchema>>;
  createJob(text: string, signal?: AbortSignal): Promise<z.infer<typeof createdJobSchema>>;
  getJob(id: string, signal?: AbortSignal): Promise<z.infer<typeof storedJobSchema>>;
  createMatch(
    jobId: string,
    candidateId: string,
    signal?: AbortSignal,
  ): Promise<z.infer<typeof matchResultSchema>>;
  getMatch(
    jobId: string,
    candidateId: string,
    signal?: AbortSignal,
  ): Promise<z.infer<typeof matchResultSchema>>;
}

const errorBodySchema = z.object({
  message: z.union([z.string(), z.array(z.string())]).optional(),
  error: z.string().optional(),
  kind: z.string().optional(),
});

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function mapErrorResponse(status: number, body: unknown): ApiError {
  const parsed = errorBodySchema.safeParse(body);
  const data = parsed.success ? parsed.data : {};
  const details =
    data.message === undefined
      ? []
      : Array.isArray(data.message)
        ? data.message
        : [data.message];

  if (data.error === 'llm_error' && status !== 429) {
    const llmKind = data.kind ?? 'unknown';
    return new ApiError(
      'llm_error',
      `The language model could not complete the request (${llmKind}).`,
      { status, details, llmKind },
    );
  }
  if (status === 429) {
    return new ApiError(
      'rate_limited',
      'Gemini rate limit reached. Wait a minute and retry.',
      { status, details, llmKind: data.kind },
    );
  }
  if (status === 400) {
    return new ApiError('validation', 'The API rejected the request.', {
      status,
      details,
    });
  }
  if (status === 404) {
    return new ApiError('not_found', 'Not found.', { status, details });
  }
  return new ApiError(
    'server',
    `The API answered with an unexpected error (HTTP ${status}).`,
    { status },
  );
}

/** Issue paths only: values from the response are never echoed. */
function describeIssues(error: z.ZodError): string[] {
  return error.issues.map(
    (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
  );
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? API_URL);

  async function request<S extends z.ZodType>(
    schema: S,
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
  ): Promise<z.infer<S>> {
    const doFetch: FetchLike = options.fetch ?? ((url, i) => fetch(url, i));
    const headers: Record<string, string> = { Accept: 'application/json' };
    const requestInit: RequestInit = { method: init.method, headers };
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      requestInit.body = JSON.stringify(init.body);
    }
    requestInit.signal = init.signal;

    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, requestInit);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError('aborted', 'Cancelled.');
      }
      throw new ApiError('network', `API not reachable at ${baseUrl}.`);
    }

    const body = await readJson(response);
    if (!response.ok) {
      throw mapErrorResponse(response.status, body);
    }
    const result = schema.safeParse(body);
    if (!result.success) {
      throw new ApiError(
        'invalid_response',
        'The API answered with an unexpected response shape.',
        { status: response.status, details: describeIssues(result.error) },
      );
    }
    return result.data;
  }

  return {
    baseUrl,
    listCandidates: (signal) =>
      request(candidateListSchema, '/profile', { method: 'GET', signal }),
    listJobs: (signal) =>
      request(jobListSchema, '/jobs', { method: 'GET', signal }),
    createJob: (text, signal) =>
      request(createdJobSchema, '/jobs', {
        method: 'POST',
        body: { text },
        signal,
      }),
    getJob: (id, signal) =>
      request(storedJobSchema, `/jobs/${encodeURIComponent(id)}`, {
        method: 'GET',
        signal,
      }),
    createMatch: (jobId, candidateId, signal) =>
      request(matchResultSchema, `/jobs/${encodeURIComponent(jobId)}/match`, {
        method: 'POST',
        body: { candidateId },
        signal,
      }),
    getMatch: (jobId, candidateId, signal) =>
      request(
        matchResultSchema,
        `/jobs/${encodeURIComponent(jobId)}/match?candidateId=${encodeURIComponent(candidateId)}`,
        { method: 'GET', signal },
      ),
  };
}

/** The client the app uses. */
export const api = createApiClient();
