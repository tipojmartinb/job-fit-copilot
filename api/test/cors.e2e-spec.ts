import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

// Requires the local database (`docker compose up -d --wait` at the repository
// root). Env values are set here so the test does not depend on the
// developer's secrets file; the LLM is never called.
process.env.GEMINI_API_KEY = 'test-key';
process.env.DATABASE_URL = 'postgres://jfc:jfc@localhost:5432/jfc';
process.env.PORT = '3003';
process.env.WEB_ORIGIN = 'http://localhost:3000';

const { AppModule } = await import('../src/app.module.js');
const { enableWebCors } = await import('../src/config/cors.js');

describe('CORS (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    enableWebCors(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it.each([
    ['POST', '/jobs'],
    ['POST', '/jobs/00000000-0000-4000-8000-000000000000/match'],
    ['PATCH', '/profile/00000000-0000-4000-8000-000000000000'],
    ['DELETE', '/profile/00000000-0000-4000-8000-000000000000'],
    ['GET', '/profile'],
  ])('answers the preflight of the web origin for %s %s', async (method, path) => {
    const res = await http()
      .options(path)
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', method)
      .set('Access-Control-Request-Headers', 'content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(res.headers['access-control-allow-methods']).toContain(method);
    expect(res.headers['access-control-allow-headers']).toBe('Content-Type');
  });

  it('does not allow another origin', async () => {
    const preflight = await http()
      .options('/jobs')
      .set('Origin', 'http://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    const simple = await http()
      .get('/health')
      .set('Origin', 'http://evil.example.com');

    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    expect(simple.status).toBe(200);
    expect(simple.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('adds the allow-origin header to a real response for the web origin', async () => {
    const res = await http()
      .get('/health')
      .set('Origin', 'http://localhost:3000')
      .expect(200);

    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
  });
});
