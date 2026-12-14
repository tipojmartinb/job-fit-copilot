import {
  CANDIDATE_ID,
  JOB_ID,
  makeCandidate,
  makeJobSummary,
  makeMatch,
  makeStoredJob,
} from '@/test/fixtures';
import { ApiError, createApiClient, normalizeBaseUrl } from './api';

const BASE = 'http://api.test:3001';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(response: Response | Error | DOMException) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    void url;
    void init;
    if (!(response instanceof Response)) throw response;
    return response;
  });
  const client = createApiClient({ baseUrl: BASE, fetch: fetchMock });
  return { client, fetchMock };
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('expected the call to fail');
}

describe('normalizeBaseUrl', () => {
  it('defaults to the local API and strips trailing slashes', () => {
    expect(normalizeBaseUrl(undefined)).toBe('http://localhost:3001');
    expect(normalizeBaseUrl('')).toBe('http://localhost:3001');
    expect(normalizeBaseUrl('http://api.example.com///')).toBe(
      'http://api.example.com',
    );
  });
});

describe('createApiClient — requests', () => {
  it('lists candidates with GET /profile', async () => {
    const body = { candidates: [makeCandidate()] };
    const { client, fetchMock } = setup(jsonResponse(200, body));

    await expect(client.listCandidates()).resolves.toEqual(body);

    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/profile`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: undefined,
    });
  });

  it('lists recent jobs with GET /jobs', async () => {
    const body = { jobs: [makeJobSummary()] };
    const { client, fetchMock } = setup(jsonResponse(200, body));

    await expect(client.listJobs()).resolves.toEqual(body);

    expect(fetchMock.mock.calls[0]![0]).toBe(`${BASE}/jobs`);
  });

  it('creates a job with POST /jobs and a JSON body, passing the abort signal', async () => {
    const created = {
      id: JOB_ID,
      requirements: makeStoredJob().requirements,
      meta: { model: 'gemini-test', droppedUngrounded: 0, elapsedMs: 10 },
    };
    const { client, fetchMock } = setup(jsonResponse(201, created));
    const controller = new AbortController();

    await expect(
      client.createJob('posting text', controller.signal),
    ).resolves.toEqual(created);

    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/jobs`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'posting text' }),
      signal: controller.signal,
    });
  });

  it('gets a stored job and its latest match', async () => {
    const job = makeStoredJob();
    const match = makeMatch();
    const { client, fetchMock } = setup(jsonResponse(200, job));

    await expect(client.getJob(JOB_ID)).resolves.toEqual(job);
    expect(fetchMock.mock.calls[0]![0]).toBe(`${BASE}/jobs/${JOB_ID}`);

    const second = setup(jsonResponse(200, match));
    await expect(
      second.client.getMatch(JOB_ID, CANDIDATE_ID),
    ).resolves.toEqual(match);
    expect(second.fetchMock.mock.calls[0]![0]).toBe(
      `${BASE}/jobs/${JOB_ID}/match?candidateId=${CANDIDATE_ID}`,
    );
  });

  it('creates a match with POST /jobs/:id/match', async () => {
    const match = makeMatch();
    const { client, fetchMock } = setup(jsonResponse(201, match));

    await expect(client.createMatch(JOB_ID, CANDIDATE_ID)).resolves.toEqual(
      match,
    );

    expect(fetchMock.mock.calls[0]![0]).toBe(`${BASE}/jobs/${JOB_ID}/match`);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ candidateId: CANDIDATE_ID }),
    });
  });
});

describe('createApiClient — response validation', () => {
  it('rejects a response that does not match the schema, naming paths and never values', async () => {
    const bad = { candidates: [{ id: CANDIDATE_ID, label: 5, evidenceCount: 'x' }] };
    const { client } = setup(jsonResponse(200, bad));

    const error = await failure(client.listCandidates());

    expect(error.kind).toBe('invalid_response');
    expect(error.message).toMatch(/unexpected/i);
    expect(error.details.join(' ')).toContain('candidates.0.label');
    expect(error.details.join(' ')).not.toContain('"x"');
  });

  it('rejects an unknown verdict, severity or recommendation', async () => {
    const match = makeMatch();
    const bad = {
      ...match,
      summary: { ...match.summary, recommendation: 'maybe' },
    };
    const { client } = setup(jsonResponse(201, bad));

    const error = await failure(client.createMatch(JOB_ID, CANDIDATE_ID));

    expect(error.kind).toBe('invalid_response');
  });

  it('accepts a null score (a job with no requirements)', async () => {
    const match = makeMatch({
      requirements: [],
      summary: {
        covered: 0,
        partial: 0,
        missing: 0,
        scorePct: null,
        recommendation: 'skip',
      },
    });
    const { client } = setup(jsonResponse(201, match));

    await expect(client.createMatch(JOB_ID, CANDIDATE_ID)).resolves.toEqual(
      match,
    );
  });

  it('reports a body that is not JSON as an invalid response', async () => {
    const { client } = setup(
      new Response('<html>oops</html>', { status: 200 }),
    );

    expect((await failure(client.listJobs())).kind).toBe('invalid_response');
  });
});

describe('createApiClient — error mapping', () => {
  it('maps 400 with a message list to field messages', async () => {
    const { client } = setup(
      jsonResponse(400, {
        statusCode: 400,
        error: 'Bad Request',
        message: ['text: Too small: expected string to have >=200 characters'],
      }),
    );

    const error = await failure(client.createJob('short'));

    expect(error.kind).toBe('validation');
    expect(error.status).toBe(400);
    expect(error.message).toBe('The API rejected the request.');
    expect(error.details).toEqual([
      'text: Too small: expected string to have >=200 characters',
    ]);
  });

  it('maps 400 with a single string message too', async () => {
    const { client } = setup(
      jsonResponse(400, {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed (uuid is expected)',
      }),
    );

    const error = await failure(client.getJob('nope'));

    expect(error.kind).toBe('validation');
    expect(error.details).toEqual(['Validation failed (uuid is expected)']);
  });

  it('maps 404 to not_found with the API message as detail', async () => {
    const { client } = setup(
      jsonResponse(404, {
        statusCode: 404,
        error: 'Not Found',
        message: `No match stored for job ${JOB_ID}`,
      }),
    );

    const error = await failure(client.getMatch(JOB_ID, CANDIDATE_ID));

    expect(error.kind).toBe('not_found');
    expect(error.status).toBe(404);
    expect(error.message).toBe('Not found.');
    expect(error.details).toEqual([`No match stored for job ${JOB_ID}`]);
  });

  it('maps 429 to the rate limit message', async () => {
    const { client } = setup(
      jsonResponse(429, {
        statusCode: 429,
        error: 'llm_error',
        kind: 'rate_limited',
        message: 'Gemini generateContent failed: rate_limited',
      }),
    );

    const error = await failure(client.createJob('x'.repeat(300)));

    expect(error.kind).toBe('rate_limited');
    expect(error.message).toBe(
      'Gemini rate limit reached. Wait a minute and retry.',
    );
  });

  it('maps 502 llm_error to a model failure that shows the kind', async () => {
    const { client } = setup(
      jsonResponse(502, {
        statusCode: 502,
        error: 'llm_error',
        kind: 'invalid_output',
        message: 'Gemini generateContent failed: invalid_output',
      }),
    );

    const error = await failure(client.createMatch(JOB_ID, CANDIDATE_ID));

    expect(error.kind).toBe('llm_error');
    expect(error.llmKind).toBe('invalid_output');
    expect(error.status).toBe(502);
    expect(error.message).toBe(
      'The language model could not complete the request (invalid_output).',
    );
    expect(error.details).toEqual([
      'Gemini generateContent failed: invalid_output',
    ]);
  });

  it('maps a 500 llm_error (unknown kind) the same way', async () => {
    const { client } = setup(
      jsonResponse(500, {
        statusCode: 500,
        error: 'llm_error',
        kind: 'unknown',
        message: 'Gemini generateContent failed: unknown',
      }),
    );

    const error = await failure(client.createJob('x'.repeat(300)));

    expect(error.kind).toBe('llm_error');
    expect(error.llmKind).toBe('unknown');
  });

  it('maps other statuses to a server error with the status code', async () => {
    const { client } = setup(
      jsonResponse(500, { statusCode: 500, message: 'Internal server error' }),
    );

    const error = await failure(client.listJobs());

    expect(error.kind).toBe('server');
    expect(error.message).toBe('The API answered with an unexpected error (HTTP 500).');
  });

  it('maps a network failure to "API not reachable at <url>"', async () => {
    const { client } = setup(new TypeError('Failed to fetch'));

    const error = await failure(client.listCandidates());

    expect(error.kind).toBe('network');
    expect(error.message).toBe(`API not reachable at ${BASE}.`);
    expect(error.status).toBeUndefined();
  });

  it('maps an aborted request to a cancellation, not a network error', async () => {
    const { client } = setup(new DOMException('aborted', 'AbortError'));

    const error = await failure(client.createJob('x'.repeat(300)));

    expect(error.kind).toBe('aborted');
    expect(error.message).toBe('Cancelled.');
  });
});
