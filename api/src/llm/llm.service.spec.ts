import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { LlmError } from './llm.error.js';
import { LlmService, type GeminiClient } from './llm.service.js';

const API_KEY = 'fake-sentinel-value-not-a-real-key';

function setup() {
  const models = {
    generateContent: vi.fn(),
    embedContent: vi.fn(),
    list: vi.fn(),
  };
  const values: Record<string, string> = {
    GEMINI_API_KEY: API_KEY,
    GEMINI_MODEL: 'test-gen-model',
    GEMINI_EMBEDDING_MODEL: 'test-embed-model',
  };
  const config = {
    get: (key: string) => values[key],
  } as unknown as ConfigService<Env, true>;
  const service = new LlmService({ models } as unknown as GeminiClient, config);
  return { models, service };
}

/** Mimics the SDK's ApiError: an Error with a numeric `status`. */
function apiError(status: number, message: string) {
  return Object.assign(new Error(message), { name: 'ApiError', status });
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
}

describe('LlmService.generateText', () => {
  it('returns the text using the configured model', async () => {
    const { models, service } = setup();
    models.generateContent.mockResolvedValue({ text: 'pong' });

    await expect(service.generateText('ping')).resolves.toBe('pong');
    expect(models.generateContent).toHaveBeenCalledWith({
      model: 'test-gen-model',
      contents: 'ping',
    });
  });

  it.each([undefined, '', '   '])(
    'throws an empty_response LlmError for %j',
    async (text) => {
      const { models, service } = setup();
      models.generateContent.mockResolvedValue({ text });

      const error = await caught(service.generateText('ping'));

      expect(error).toBeInstanceOf(LlmError);
      expect((error as LlmError).kind).toBe('empty_response');
    },
  );

  it.each([
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [400, 'invalid_request'],
    [404, 'invalid_request'],
    [401, 'unknown'],
    [403, 'unknown'],
  ])('maps HTTP %i to kind %s', async (status, kind) => {
    const { models, service } = setup();
    models.generateContent.mockRejectedValue(apiError(status, 'boom'));

    const error = await caught(service.generateText('ping'));

    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe(kind);
    expect((error as LlmError).status).toBe(status);
  });

  it('maps errors without an HTTP status to unknown', async () => {
    const { models, service } = setup();
    models.generateContent.mockRejectedValue(new Error('socket hang up'));

    const error = await caught(service.generateText('ping'));

    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe('unknown');
    expect((error as LlmError).status).toBeUndefined();
  });

  it('never includes the API key in the thrown error', async () => {
    const { models, service } = setup();
    const raw = apiError(
      400,
      `API key not valid: ${API_KEY} (url=https://x/?key=${API_KEY})`,
    );
    raw.stack = `${raw.stack}\n key=${API_KEY}`;
    models.generateContent.mockRejectedValue(raw);

    const error = (await caught(service.generateText('ping'))) as LlmError;

    expect(error.message).not.toContain(API_KEY);
    expect(String(error.stack)).not.toContain(API_KEY);
    expect(JSON.stringify(error)).not.toContain(API_KEY);
    expect(error.cause).toBeUndefined();
  });

  it('does not wrap an LlmError twice', async () => {
    const { models, service } = setup();
    const original = new LlmError('rate_limited', 'x', 429);
    models.generateContent.mockRejectedValue(original);

    await expect(service.generateText('ping')).rejects.toBe(original);
  });
});

describe('LlmService.embed', () => {
  it('returns one vector per text using the configured model', async () => {
    const { models, service } = setup();
    models.embedContent.mockResolvedValue({
      embeddings: [{ values: [0.1, 0.2, 0.3] }, { values: [0.4, 0.5, 0.6] }],
    });

    await expect(service.embed(['a', 'b'])).resolves.toEqual([
      [0.1, 0.2, 0.3],
      [0.4, 0.5, 0.6],
    ]);
    expect(models.embedContent).toHaveBeenCalledWith({
      model: 'test-embed-model',
      contents: ['a', 'b'],
    });
  });

  it('returns [] without calling the API for no texts', async () => {
    const { models, service } = setup();

    await expect(service.embed([])).resolves.toEqual([]);
    expect(models.embedContent).not.toHaveBeenCalled();
  });

  it.each([
    ['no embeddings', { embeddings: undefined }],
    ['empty embeddings', { embeddings: [] }],
    ['a count mismatch', { embeddings: [{ values: [1] }] }],
    ['a missing vector', { embeddings: [{ values: [1] }, {}] }],
    ['an empty vector', { embeddings: [{ values: [1] }, { values: [] }] }],
  ])('throws empty_response for %s', async (_label, response) => {
    const { models, service } = setup();
    models.embedContent.mockResolvedValue(response);

    const error = await caught(service.embed(['a', 'b']));

    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe('empty_response');
  });

  it('maps SDK failures (429) without leaking the API key', async () => {
    const { models, service } = setup();
    models.embedContent.mockRejectedValue(
      apiError(429, `quota exceeded for key ${API_KEY}`),
    );

    const error = (await caught(service.embed(['a']))) as LlmError;

    expect(error).toBeInstanceOf(LlmError);
    expect(error.kind).toBe('rate_limited');
    expect(error.status).toBe(429);
    expect(error.message).not.toContain(API_KEY);
  });
});

describe('LlmService.listModels', () => {
  it('returns names and supported actions across pages', async () => {
    const { models, service } = setup();
    const pages = [
      { name: 'models/a', supportedActions: ['generateContent'] },
      { name: 'models/b', supportedActions: ['embedContent'] },
      { name: 'models/c' },
      { supportedActions: ['generateContent'] },
    ];
    models.list.mockResolvedValue({
      async *[Symbol.asyncIterator]() {
        yield* pages;
      },
    });

    await expect(service.listModels()).resolves.toEqual([
      { name: 'models/a', supportedActions: ['generateContent'] },
      { name: 'models/b', supportedActions: ['embedContent'] },
      { name: 'models/c', supportedActions: [] },
    ]);
  });

  it('maps SDK failures to LlmError', async () => {
    const { models, service } = setup();
    models.list.mockRejectedValue(apiError(503, 'down'));

    const error = await caught(service.listModels());

    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe('unavailable');
  });
});
