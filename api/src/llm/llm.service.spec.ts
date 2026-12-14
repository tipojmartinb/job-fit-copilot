import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '../config/env.schema.js';
import { LlmError } from './llm.error.js';
import {
  EMBED_BATCH_SIZE,
  LlmService,
  type GeminiClient,
} from './llm.service.js';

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

  it('includes the model name in the error message, without the API key', async () => {
    const { models, service } = setup();
    models.generateContent.mockRejectedValue(apiError(503, 'boom'));

    const error = (await caught(service.generateText('ping'))) as LlmError;

    expect(error.message).toBe(
      'Gemini generateContent (model test-gen-model) failed: unavailable (HTTP 503)',
    );
    expect(error.message).not.toContain(API_KEY);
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

  it('passes the task type through config when given', async () => {
    const { models, service } = setup();
    models.embedContent.mockResolvedValue({ embeddings: [{ values: [1] }] });

    await service.embed(['q'], { taskType: 'RETRIEVAL_QUERY' });

    expect(models.embedContent).toHaveBeenCalledWith({
      model: 'test-embed-model',
      contents: ['q'],
      config: { taskType: 'RETRIEVAL_QUERY' },
    });
  });

  it('sends at most EMBED_BATCH_SIZE texts per request and keeps the order', async () => {
    const { models, service } = setup();
    models.embedContent.mockImplementation(
      async ({ contents }: { contents: string[] }) => ({
        embeddings: contents.map((text) => ({ values: [Number(text)] })),
      }),
    );
    const texts = Array.from({ length: EMBED_BATCH_SIZE * 2 + 3 }, (_, i) =>
      String(i),
    );

    const vectors = await service.embed(texts, {
      taskType: 'RETRIEVAL_DOCUMENT',
    });

    expect(vectors).toEqual(texts.map((text) => [Number(text)]));
    expect(models.embedContent).toHaveBeenCalledTimes(3);
    const sizes = models.embedContent.mock.calls.map(
      ([params]) => (params as { contents: string[] }).contents.length,
    );
    expect(sizes).toEqual([EMBED_BATCH_SIZE, EMBED_BATCH_SIZE, 3]);
    for (const [params] of models.embedContent.mock.calls) {
      expect((params as { config: unknown }).config).toEqual({
        taskType: 'RETRIEVAL_DOCUMENT',
      });
    }
  });

  it('throws empty_response when any batch returns the wrong count', async () => {
    const { models, service } = setup();
    models.embedContent
      .mockResolvedValueOnce({
        embeddings: Array.from({ length: EMBED_BATCH_SIZE }, () => ({
          values: [1],
        })),
      })
      .mockResolvedValueOnce({ embeddings: [] });
    const texts = Array.from({ length: EMBED_BATCH_SIZE + 1 }, () => 'a');

    const error = await caught(service.embed(texts));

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
    expect(error.message).toBe(
      'Gemini embedContent (model test-embed-model) failed: rate_limited (HTTP 429)',
    );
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

const answerSchema = z.object({
  answer: z.string().min(1),
  score: z.number().nullable(),
});
const VALID_JSON = JSON.stringify({ answer: 'yes', score: null });

function retryOptions() {
  const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
  return { sleep, random: () => 1 };
}

describe('LlmService.generateJson', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks Gemini for JSON with a JSON schema and returns the parsed value', async () => {
    const { models, service } = setup();
    models.generateContent.mockResolvedValue({ text: VALID_JSON });

    await expect(
      service.generateJson('extract', answerSchema, retryOptions()),
    ).resolves.toEqual({ answer: 'yes', score: null });

    expect(models.generateContent).toHaveBeenCalledTimes(1);
    const params = models.generateContent.mock.calls[0]![0];
    expect(params.model).toBe('test-gen-model');
    expect(params.contents).toBe('extract');
    expect(params.config.responseMimeType).toBe('application/json');
    expect(params.config.responseJsonSchema).toMatchObject({
      type: 'object',
      required: ['answer', 'score'],
      properties: { answer: { type: 'string' } },
    });
  });

  it('strips JSON Schema keywords Gemini rejects or cannot serve', async () => {
    const { models, service } = setup();
    models.generateContent.mockResolvedValue({ text: '{"n":1,"items":[]}' });
    const schema = z.object({
      n: z.number().min(0).max(60).nullable(),
      items: z.array(z.string().min(1).max(10).regex(/^a/)).min(0).max(80),
    });

    await service.generateJson('extract', schema, retryOptions());

    const sent = models.generateContent.mock.calls[0]![0].config
      .responseJsonSchema as Record<string, unknown>;
    const serialized = JSON.stringify(sent);
    for (const keyword of [
      '$schema',
      'minLength',
      'maxLength',
      'pattern',
      'minimum',
      'maximum',
      'minItems',
      'maxItems',
    ]) {
      expect(serialized).not.toContain(`"${keyword}"`);
    }
    // Structure is kept.
    expect(sent).toMatchObject({
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'string' } } },
    });
  });

  it('still validates the stripped constraints with Zod on the answer', async () => {
    const { models, service } = setup();
    models.generateContent.mockResolvedValue({ text: '{"n":99}' });
    const schema = z.object({ n: z.number().max(60) });

    const error = (await caught(
      service.generateJson('extract', schema, retryOptions()),
    )) as LlmError;

    expect(error.kind).toBe('invalid_output');
  });

  it.each([429, 503])(
    'retries HTTP %i with exponential backoff and jitter, then succeeds',
    async (status) => {
      const { models, service } = setup();
      models.generateContent
        .mockRejectedValueOnce(apiError(status, 'busy'))
        .mockRejectedValueOnce(apiError(status, 'busy'))
        .mockResolvedValueOnce({ text: VALID_JSON });
      const options = retryOptions();

      await expect(
        service.generateJson('extract', answerSchema, options),
      ).resolves.toEqual({ answer: 'yes', score: null });

      expect(models.generateContent).toHaveBeenCalledTimes(3);
      // random() = 1 -> the full delay: base 500 ms, then 500 * 2.
      expect(options.sleep.mock.calls.map(([ms]) => ms)).toEqual([500, 1000]);
    },
  );

  it('applies jitter between half and the full delay', async () => {
    const { models, service } = setup();
    models.generateContent
      .mockRejectedValueOnce(apiError(503, 'busy'))
      .mockResolvedValueOnce({ text: VALID_JSON });
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});

    await service.generateJson('extract', answerSchema, {
      sleep,
      random: () => 0,
    });

    expect(sleep).toHaveBeenCalledWith(250);
  });

  it('caps the delay and honours the configured attempts, base and factor', async () => {
    const { models, service } = setup();
    models.generateContent.mockRejectedValue(apiError(503, 'busy'));
    const options = {
      ...retryOptions(),
      maxAttempts: 5,
      baseDelayMs: 1000,
      factor: 3,
      maxDelayMs: 4000,
    };

    const error = (await caught(
      service.generateJson('extract', answerSchema, options),
    )) as LlmError;

    expect(models.generateContent).toHaveBeenCalledTimes(5);
    expect(options.sleep.mock.calls.map(([ms]) => ms)).toEqual([
      1000, 3000, 4000, 4000,
    ]);
    expect(error).toBeInstanceOf(LlmError);
    expect(error.kind).toBe('unavailable');
    expect(error.message).toBe(
      'Gemini generateContent (model test-gen-model) failed: unavailable (HTTP 503)',
    );
  });

  it('uses 3 attempts by default and then throws the last error', async () => {
    const { models, service } = setup();
    models.generateContent.mockRejectedValue(apiError(429, 'quota'));

    const error = (await caught(
      service.generateJson('extract', answerSchema, retryOptions()),
    )) as LlmError;

    expect(models.generateContent).toHaveBeenCalledTimes(3);
    expect(error.kind).toBe('rate_limited');
  });

  it.each([
    [400, 'invalid_request'],
    [404, 'invalid_request'],
    [401, 'unknown'],
  ])('never retries HTTP %i (%s)', async (status, kind) => {
    const { models, service } = setup();
    models.generateContent.mockRejectedValue(apiError(status, 'nope'));
    const options = retryOptions();

    const error = (await caught(
      service.generateJson('extract', answerSchema, options),
    )) as LlmError;

    expect(models.generateContent).toHaveBeenCalledTimes(1);
    expect(options.sleep).not.toHaveBeenCalled();
    expect(error.kind).toBe(kind);
  });

  it('does not retry empty responses', async () => {
    const { models, service } = setup();
    models.generateContent.mockResolvedValue({ text: '  ' });

    const error = (await caught(
      service.generateJson('extract', answerSchema, retryOptions()),
    )) as LlmError;

    expect(models.generateContent).toHaveBeenCalledTimes(1);
    expect(error.kind).toBe('empty_response');
  });

  it('logs each retry with the attempt number and kind only', async () => {
    const { models, service } = setup();
    models.generateContent
      .mockRejectedValueOnce(
        apiError(429, `quota exceeded for key ${API_KEY} please wait 30s`),
      )
      .mockResolvedValueOnce({ text: VALID_JSON });

    await service.generateJson('extract', answerSchema, retryOptions());

    expect(warn).toHaveBeenCalledTimes(1);
    const logged = String(warn.mock.calls[0]![0]);
    expect(logged).toContain('attempt 1/3');
    expect(logged).toContain('rate_limited');
    expect(logged).not.toContain(API_KEY);
    expect(logged).not.toContain('please wait');
  });

  it('makes one repair attempt that cites the issue paths when the JSON is invalid', async () => {
    const { models, service } = setup();
    models.generateContent
      .mockResolvedValueOnce({ text: '{"answer": "", "score": "high"}' })
      .mockResolvedValueOnce({ text: VALID_JSON });

    await expect(
      service.generateJson('extract', answerSchema, retryOptions()),
    ).resolves.toEqual({ answer: 'yes', score: null });

    expect(models.generateContent).toHaveBeenCalledTimes(2);
    const repair = models.generateContent.mock.calls[1]![0];
    expect(repair.contents).toContain('extract');
    expect(repair.contents).toContain('answer');
    expect(repair.contents).toContain('score');
    expect(repair.config.responseMimeType).toBe('application/json');
    expect(repair.contents).not.toContain(API_KEY);
  });

  it('repairs output that is not JSON at all', async () => {
    const { models, service } = setup();
    models.generateContent
      .mockResolvedValueOnce({ text: 'Sure! Here is the answer: yes' })
      .mockResolvedValueOnce({ text: VALID_JSON });

    await expect(
      service.generateJson('extract', answerSchema, retryOptions()),
    ).resolves.toEqual({ answer: 'yes', score: null });
    expect(models.generateContent).toHaveBeenCalledTimes(2);
    expect(models.generateContent.mock.calls[1]![0].contents).toMatch(
      /not valid JSON/i,
    );
  });

  it('throws invalid_output when the repair attempt is invalid too (no third call)', async () => {
    const { models, service } = setup();
    models.generateContent.mockResolvedValue({ text: '{"answer": 5}' });

    const error = (await caught(
      service.generateJson('extract', answerSchema, retryOptions()),
    )) as LlmError;

    expect(models.generateContent).toHaveBeenCalledTimes(2);
    expect(error).toBeInstanceOf(LlmError);
    expect(error.kind).toBe('invalid_output');
    expect(error.message).toContain('test-gen-model');
    expect(error.message).not.toContain(API_KEY);
  });

  it('retries transient errors inside the repair attempt too', async () => {
    const { models, service } = setup();
    models.generateContent
      .mockResolvedValueOnce({ text: 'not json' })
      .mockRejectedValueOnce(apiError(503, 'busy'))
      .mockResolvedValueOnce({ text: VALID_JSON });
    const options = retryOptions();

    await expect(
      service.generateJson('extract', answerSchema, options),
    ).resolves.toEqual({ answer: 'yes', score: null });
    expect(options.sleep).toHaveBeenCalledTimes(1);
  });
});
