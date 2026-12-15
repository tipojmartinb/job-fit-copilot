import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { LlmController } from './llm.controller.js';
import { LlmError } from './llm.error.js';
import { LlmService } from './llm.service.js';

// A fake sentinel (not key-shaped) used to prove it never reaches a response.
const FAKE_KEY = 'fake-sentinel-not-a-real-key';

interface Settings {
  NODE_ENV: 'development' | 'test' | 'production';
  LLM_PLAYGROUND_ENABLED: boolean;
}

function fakeLlm() {
  return {
    generateText: vi.fn<LlmService['generateText']>(),
    embed: vi.fn<LlmService['embed']>(),
    listModels: vi.fn<LlmService['listModels']>(),
  };
}

describe('LLM playground controller', () => {
  let app: INestApplication<App>;
  let llm: ReturnType<typeof fakeLlm>;

  async function start(settings: Partial<Settings> = {}) {
    const values: Record<string, unknown> = {
      NODE_ENV: 'test',
      LLM_PLAYGROUND_ENABLED: false,
      GEMINI_API_KEY: FAKE_KEY,
      GEMINI_MODEL: 'fake-text-model',
      GEMINI_EMBEDDING_MODEL: 'fake-embedding-model',
      ...settings,
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [LlmController],
      providers: [
        { provide: LlmService, useValue: llm },
        { provide: ConfigService, useValue: { get: (k: string) => values[k] } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }

  beforeEach(() => {
    llm = fakeLlm();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('POST /llm/generate', () => {
    it('returns 200 with model, text and elapsedMs', async () => {
      await start();
      llm.generateText.mockResolvedValue('pong');

      const res = await request(app.getHttpServer())
        .post('/llm/generate')
        .send({ prompt: '  Reply with exactly one word: pong  ' })
        .expect(200);

      expect(res.body).toEqual({
        model: 'fake-text-model',
        text: 'pong',
        elapsedMs: expect.any(Number),
      });
      expect(res.body.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(llm.generateText).toHaveBeenCalledExactlyOnceWith(
        'Reply with exactly one word: pong',
      );
    });

    it('returns 400 listing the field for an empty or blank prompt', async () => {
      await start();

      for (const prompt of ['', '   ']) {
        const res = await request(app.getHttpServer())
          .post('/llm/generate')
          .send({ prompt })
          .expect(400);

        expect(res.body.statusCode).toBe(400);
        expect(res.body.message).toEqual([expect.stringMatching(/^prompt: /)]);
      }
      expect(llm.generateText).not.toHaveBeenCalled();
    });

    it('returns 400 when the prompt is missing or not a string', async () => {
      await start();

      for (const body of [{}, { prompt: 42 }]) {
        const res = await request(app.getHttpServer())
          .post('/llm/generate')
          .send(body)
          .expect(400);
        expect(res.body.message).toEqual([expect.stringMatching(/^prompt: /)]);
      }
      expect(llm.generateText).not.toHaveBeenCalled();
    });

    it('accepts 4000 characters and rejects 4001 with 400', async () => {
      await start();
      llm.generateText.mockResolvedValue('ok');

      await request(app.getHttpServer())
        .post('/llm/generate')
        .send({ prompt: 'a'.repeat(4000) })
        .expect(200);
      const res = await request(app.getHttpServer())
        .post('/llm/generate')
        .send({ prompt: 'a'.repeat(4001) })
        .expect(400);

      expect(res.body.message).toEqual([expect.stringMatching(/^prompt: /)]);
      expect(llm.generateText).toHaveBeenCalledTimes(1);
    });
  });

  describe('POST /llm/embed', () => {
    it('returns 200 with only a 5-number preview of the first vector', async () => {
      await start();
      const full = Array.from({ length: 3072 }, (_, i) => i / 10);
      llm.embed.mockResolvedValue([full, full.map((n) => n + 1)]);

      const res = await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: ['first text', 'second text'] })
        .expect(200);

      expect(res.body).toEqual({
        model: 'fake-embedding-model',
        count: 2,
        dimension: 3072,
        preview: [0, 0.1, 0.2, 0.3, 0.4],
      });
      expect(JSON.stringify(res.body)).not.toContain('307.1');
      expect(JSON.stringify(res.body).length).toBeLessThan(300);
      expect(llm.embed).toHaveBeenCalledExactlyOnceWith([
        'first text',
        'second text',
      ]);
    });

    it('returns 400 for an empty texts array', async () => {
      await start();

      const res = await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: [] })
        .expect(400);

      expect(res.body.message).toEqual([expect.stringMatching(/^texts: /)]);
      expect(llm.embed).not.toHaveBeenCalled();
    });

    it('accepts 8 texts and rejects 9 with 400', async () => {
      await start();
      llm.embed.mockResolvedValue([[1, 2, 3]]);

      await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: Array.from({ length: 8 }, () => 'x') })
        .expect(200);
      const res = await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: Array.from({ length: 9 }, () => 'x') })
        .expect(400);

      expect(res.body.message).toEqual([expect.stringMatching(/^texts: /)]);
      expect(llm.embed).toHaveBeenCalledTimes(1);
    });

    it('returns 400 naming the index of an empty or too long text', async () => {
      await start();

      const empty = await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: ['ok', ''] })
        .expect(400);
      const long = await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: ['a'.repeat(2001)] })
        .expect(400);

      expect(empty.body.message).toEqual([
        expect.stringMatching(/^texts\.1: /),
      ]);
      expect(long.body.message).toEqual([expect.stringMatching(/^texts\.0: /)]);
      expect(llm.embed).not.toHaveBeenCalled();
    });
  });

  describe('GET /llm/models', () => {
    it('returns only models that support generateContent or embedContent', async () => {
      await start();
      llm.listModels.mockResolvedValue([
        { name: 'models/text', supportedActions: ['generateContent'] },
        { name: 'models/embed', supportedActions: ['embedContent'] },
        {
          name: 'models/both',
          supportedActions: ['generateContent', 'embedContent'],
        },
        { name: 'models/other', supportedActions: ['predict'] },
        { name: 'models/none', supportedActions: [] },
      ]);

      const res = await request(app.getHttpServer())
        .get('/llm/models')
        .expect(200);

      expect(res.body).toEqual({
        count: 3,
        models: [
          { name: 'models/text', supportedActions: ['generateContent'] },
          { name: 'models/embed', supportedActions: ['embedContent'] },
          {
            name: 'models/both',
            supportedActions: ['generateContent', 'embedContent'],
          },
        ],
      });
    });
  });

  describe('LlmError mapping', () => {
    const cases: [LlmError['kind'], number][] = [
      ['rate_limited', 429],
      ['unavailable', 502],
      ['invalid_request', 502],
      ['not_found', 502],
      ['empty_response', 502],
      ['invalid_output', 502],
      ['unknown', 500],
    ];

    it.each(cases)(
      'maps %s to HTTP %i with a JSON error body',
      async (kind, status) => {
        await start();
        llm.generateText.mockRejectedValue(
          new LlmError(kind, `Gemini generateContent failed: ${kind}`, 429),
        );

        const res = await request(app.getHttpServer())
          .post('/llm/generate')
          .send({ prompt: 'hello' })
          .expect(status);

        expect(res.body).toEqual({
          statusCode: status,
          error: 'llm_error',
          kind,
          message: `Gemini generateContent failed: ${kind}`,
        });
        expect(JSON.stringify(res.body)).not.toContain(FAKE_KEY);
      },
    );

    it('maps errors from embed and models too', async () => {
      await start();
      llm.embed.mockRejectedValue(new LlmError('rate_limited', 'slow down'));
      llm.listModels.mockRejectedValue(new LlmError('unavailable', 'down'));

      const embed = await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: ['a'] })
        .expect(429);
      const models = await request(app.getHttpServer())
        .get('/llm/models')
        .expect(502);

      expect(embed.body.kind).toBe('rate_limited');
      expect(models.body.kind).toBe('unavailable');
    });
  });

  describe('production guard', () => {
    it('answers 404 like a missing route in production', async () => {
      await start({ NODE_ENV: 'production' });

      const get = await request(app.getHttpServer())
        .get('/llm/models')
        .expect(404);
      const post = await request(app.getHttpServer())
        .post('/llm/generate')
        .send({ prompt: 'hello' })
        .expect(404);
      await request(app.getHttpServer())
        .post('/llm/embed')
        .send({ texts: [] })
        .expect(404);

      expect(get.body).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Cannot GET /llm/models',
      });
      expect(post.body.message).toBe('Cannot POST /llm/generate');
      expect(llm.listModels).not.toHaveBeenCalled();
      expect(llm.generateText).not.toHaveBeenCalled();
      expect(llm.embed).not.toHaveBeenCalled();
    });

    it('serves the routes in production when LLM_PLAYGROUND_ENABLED is true', async () => {
      await start({ NODE_ENV: 'production', LLM_PLAYGROUND_ENABLED: true });
      llm.listModels.mockResolvedValue([]);

      const res = await request(app.getHttpServer())
        .get('/llm/models')
        .expect(200);

      expect(res.body).toEqual({ count: 0, models: [] });
    });

    it('serves the routes in development without the flag', async () => {
      await start({ NODE_ENV: 'development' });
      llm.listModels.mockResolvedValue([]);

      await request(app.getHttpServer()).get('/llm/models').expect(200);
    });
  });
});
