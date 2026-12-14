import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { corsOptions, enableWebCors } from './cors.js';
import { validateEnv } from './env.schema.js';

const WEB = 'http://localhost:3000';
const OTHER = 'http://evil.example.com';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

async function createApp(env: Record<string, string>) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        load: [() => validateEnv(env)],
      }),
    ],
    controllers: [PingController],
  }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  enableWebCors(app);
  await app.init();
  return app;
}

const baseEnv = {
  GEMINI_API_KEY: 'test-key',
  DATABASE_URL: 'postgres://jfc:jfc@localhost:5432/jfc',
};

describe('corsOptions', () => {
  it('allows exactly one origin, the verbs the UI uses and the JSON content type', () => {
    expect(corsOptions(WEB)).toEqual({
      origin: [WEB],
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type'],
    });
  });
});

describe('enableWebCors', () => {
  let app: INestApplication<App>;

  afterEach(async () => {
    await app.close();
  });

  it('answers the preflight of the configured origin (default localhost:3000)', async () => {
    app = await createApp(baseEnv);

    const res = await request(app.getHttpServer())
      .options('/ping')
      .set('Origin', WEB)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(WEB);
    expect(res.headers['access-control-allow-methods']).toBe(
      'GET,POST,PATCH,DELETE',
    );
    expect(res.headers['access-control-allow-headers']).toBe('Content-Type');
    expect(res.headers.vary).toMatch(/Origin/);
  });

  it('does not allow any other origin, on the preflight or on a plain request', async () => {
    app = await createApp(baseEnv);

    const preflight = await request(app.getHttpServer())
      .options('/ping')
      .set('Origin', OTHER)
      .set('Access-Control-Request-Method', 'POST');
    const simple = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', OTHER);

    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    expect(simple.status).toBe(200);
    expect(simple.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('never answers with a wildcard', async () => {
    app = await createApp(baseEnv);

    const res = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', WEB);

    expect(res.headers['access-control-allow-origin']).toBe(WEB);
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('follows WEB_ORIGIN and stops allowing the default origin', async () => {
    app = await createApp({ ...baseEnv, WEB_ORIGIN: 'https://app.example.com/' });

    const allowed = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', 'https://app.example.com');
    const denied = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', WEB);

    expect(allowed.headers['access-control-allow-origin']).toBe(
      'https://app.example.com',
    );
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('adds no CORS header to requests without an Origin (curl, Postman)', async () => {
    app = await createApp(baseEnv);

    const res = await request(app.getHttpServer()).get('/ping');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
