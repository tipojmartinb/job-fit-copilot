import {
  CANDIDATE_ID,
  makeCvPreview,
  makeIngestResult,
  makeStoredEvidence,
} from '@/test/fixtures';
import { ApiError, createApiClient, type CvRequestBody } from './api';

const BASE = 'http://api.test:3001';

const BODY: CvRequestBody = {
  label: 'synthetic-alex',
  text: 'Synthetic CV text. '.repeat(20),
  redactTerms: ['Alex Example'],
  profile: {
    countryCode: 'AR',
    authorizedCountries: ['AR', 'UY'],
    utcOffsetMinutes: -180,
  },
};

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

describe('createApiClient — profile: preview', () => {
  it('posts the CV body to /profile/cv/preview and returns the validated preview', async () => {
    const preview = makeCvPreview();
    const { client, fetchMock } = setup(jsonResponse(200, preview));

    await expect(client.previewCv(BODY)).resolves.toEqual(preview);

    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/profile/cv/preview`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(BODY),
      signal: undefined,
    });
  });

  it('rejects a preview without the redaction counts, naming the path and never the value', async () => {
    const bad = { redactedText: 'SECRET-TEXT', chunkCount: 2 };
    const { client } = setup(jsonResponse(200, bad));

    const error = await failure(client.previewCv(BODY));

    expect(error.kind).toBe('invalid_response');
    expect(error.details.join(' ')).toContain('redactions');
    expect(error.details.join(' ')).not.toContain('SECRET-TEXT');
  });

  it('maps a 400 to a validation error with the field messages', async () => {
    const { client } = setup(
      jsonResponse(400, { message: ['text: too short'] }),
    );

    const error = await failure(client.previewCv(BODY));

    expect(error.kind).toBe('validation');
    expect(error.details).toEqual(['text: too short']);
  });

  it('reports an unreachable API without echoing the CV', async () => {
    const { client } = setup(new TypeError('fetch failed'));

    const error = await failure(client.previewCv(BODY));

    expect(error.kind).toBe('network');
    expect(error.message).not.toContain('Synthetic CV');
  });
});

describe('createApiClient — profile: ingest', () => {
  it('posts the CV body to /profile/cv and returns the stored result', async () => {
    const result = makeIngestResult({ chunks: 7 });
    const { client, fetchMock } = setup(jsonResponse(201, result));

    await expect(client.ingestCv(BODY)).resolves.toEqual(result);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/profile/cv`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual(BODY);
  });

  it('maps an LLM failure (502) and a rate limit (429)', async () => {
    const llm = setup(
      jsonResponse(502, { error: 'llm_error', kind: 'unavailable' }),
    );
    const limited = setup(jsonResponse(429, { error: 'llm_error', kind: 'rate_limited' }));

    expect((await failure(llm.client.ingestCv(BODY))).kind).toBe('llm_error');
    expect((await failure(limited.client.ingestCv(BODY))).kind).toBe(
      'rate_limited',
    );
  });

  it('passes the abort signal through and maps an abort to kind aborted', async () => {
    const controller = new AbortController();
    const { client, fetchMock } = setup(
      new DOMException('aborted', 'AbortError'),
    );

    const error = await failure(client.ingestCv(BODY, controller.signal));

    expect(error.kind).toBe('aborted');
    expect(fetchMock.mock.calls[0]![1]?.signal).toBe(controller.signal);
  });
});

describe('createApiClient — profile: evidence and delete', () => {
  it('lists the stored evidence with GET /profile/:id/evidence', async () => {
    const body = { count: 1, evidence: [makeStoredEvidence()] };
    const { client, fetchMock } = setup(jsonResponse(200, body));

    await expect(client.listEvidence(CANDIDATE_ID)).resolves.toEqual(body);

    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE}/profile/${CANDIDATE_ID}/evidence`,
      { method: 'GET', headers: { Accept: 'application/json' }, signal: undefined },
    );
  });

  it('maps an unknown candidate to not_found', async () => {
    const { client } = setup(jsonResponse(404, { message: 'nope' }));

    expect((await failure(client.listEvidence(CANDIDATE_ID))).kind).toBe(
      'not_found',
    );
  });

  it('deletes with DELETE /profile/:id and accepts the empty 204 answer', async () => {
    const { client, fetchMock } = setup(new Response(null, { status: 204 }));

    await expect(client.deleteCandidate(CANDIDATE_ID)).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/profile/${CANDIDATE_ID}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
      signal: undefined,
    });
  });

  it('maps a failed delete (404, 500) to errors', async () => {
    const missing = setup(jsonResponse(404, { message: 'nope' }));
    const broken = setup(jsonResponse(500, { message: 'boom' }));

    expect((await failure(missing.client.deleteCandidate(CANDIDATE_ID))).kind).toBe('not_found');
    expect((await failure(broken.client.deleteCandidate(CANDIDATE_ID))).kind).toBe('server');
  });
});
