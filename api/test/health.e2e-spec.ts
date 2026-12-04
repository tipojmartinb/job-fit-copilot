import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

// Requires the local database: run `docker compose up -d --wait` from the
// repository root before `npm run test:e2e`. Env values are provided here so
// the test does not depend on the developer's secrets file.
process.env.GEMINI_API_KEY = 'test-key';
process.env.DATABASE_URL = 'postgres://jfc:jfc@localhost:5432/jfc';
process.env.PORT = '3001';

const { AppModule } = await import('../src/app.module.js');

describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 with the database up', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.info.database.status).toBe('up');
    expect(res.body.error).toEqual({});
    expect(res.body.details.database.status).toBe('up');
  });
});
