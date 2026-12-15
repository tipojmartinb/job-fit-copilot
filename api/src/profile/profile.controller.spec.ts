import { NotFoundException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { LlmError } from '../llm/llm.error.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

const ID = '11111111-1111-4111-8111-111111111111';
const CV = 'Backend engineer with Kubernetes experience. '.repeat(10);

describe('ProfileController', () => {
  let app: INestApplication<App>;
  const profile = {
    ingestCv: vi.fn(),
    previewCv: vi.fn(),
    listEvidence: vi.fn(),
    search: vi.fn(),
    remove: vi.fn(),
    updateProfile: vi.fn(),
    listCandidates: vi.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProfileController],
      providers: [{ provide: ProfileService, useValue: profile }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const fn of Object.values(profile)) fn.mockReset();
  });

  const http = () => request(app.getHttpServer());

  describe('GET /profile', () => {
    it('returns the candidate list', async () => {
      const body = {
        candidates: [
          {
            id: ID,
            label: 'me',
            evidenceCount: 20,
            createdAt: '2026-02-03T04:05:06.000Z',
          },
        ],
      };
      profile.listCandidates.mockResolvedValue(body);

      const res = await http().get('/profile');

      expect(res.status).toBe(200);
      expect(res.body).toEqual(body);
    });
  });

  describe('POST /profile/cv', () => {
    it('returns 201 with the ingest summary and passes the trimmed input', async () => {
      const summary = {
        candidateId: ID,
        chunks: 3,
        redactions: { email: 1, phone: 0, url: 0, term: 2 },
      };
      profile.ingestCv.mockResolvedValue(summary);

      const res = await http()
        .post('/profile/cv')
        .send({ label: '  me  ', text: `  ${CV}  `, redactTerms: ['Ann Doe'] });

      expect(res.status).toBe(201);
      expect(res.body).toEqual(summary);
      expect(profile.ingestCv).toHaveBeenCalledWith({
        label: 'me',
        text: CV.trim(),
        redactTerms: ['Ann Doe'],
      });
    });

    it('defaults redactTerms to an empty list', async () => {
      profile.ingestCv.mockResolvedValue({});

      await http()
        .post('/profile/cv')
        .send({ label: 'me', text: CV })
        .expect(201);

      expect(profile.ingestCv).toHaveBeenCalledWith(
        expect.objectContaining({ redactTerms: [] }),
      );
    });

    it.each([
      ['missing label', { text: CV }, /^label: /],
      ['empty label', { label: '  ', text: CV }, /^label: /],
      ['label over 80 chars', { label: 'a'.repeat(81), text: CV }, /^label: /],
      ['missing text', { label: 'me' }, /^text: /],
      [
        'text under 200 chars',
        { label: 'me', text: 'x'.repeat(199) },
        /^text: /,
      ],
      [
        'text over 30000 chars',
        { label: 'me', text: 'x'.repeat(30001) },
        /^text: /,
      ],
      ['non-string text', { label: 'me', text: 42 }, /^text: /],
      [
        'more than 20 terms',
        {
          label: 'me',
          text: CV,
          redactTerms: Array.from({ length: 21 }, (_, i) => `t${i}`),
        },
        /^redactTerms/,
      ],
      [
        'an empty term',
        { label: 'me', text: CV, redactTerms: [''] },
        /^redactTerms/,
      ],
      [
        'a term over 200 chars',
        { label: 'me', text: CV, redactTerms: ['x'.repeat(201)] },
        /^redactTerms/,
      ],
      [
        'a non-string term',
        { label: 'me', text: CV, redactTerms: [123] },
        /^redactTerms/,
      ],
    ])('returns 400 for %s', async (_label, body, pattern) => {
      const res = await http().post('/profile/cv').send(body);

      expect(res.status).toBe(400);
      expect(res.body.message).toEqual([expect.stringMatching(pattern)]);
      expect(profile.ingestCv).not.toHaveBeenCalled();
    });

    it('accepts the exact limits', async () => {
      profile.ingestCv.mockResolvedValue({});
      const terms = Array.from({ length: 20 }, (_, i) => `term${i}`);

      await http()
        .post('/profile/cv')
        .send({
          label: 'a'.repeat(80),
          text: 'x'.repeat(200),
          redactTerms: terms,
        })
        .expect(201);
      await http()
        .post('/profile/cv')
        .send({
          label: 'me',
          text: 'x'.repeat(30000),
          redactTerms: ['y'.repeat(200)],
        })
        .expect(201);
    });

    it('never echoes the text or the terms in a validation error', async () => {
      const secretTerm = 'Secret Person Name';
      const res = await http()
        .post('/profile/cv')
        .send({
          label: 'me',
          text: 'short secret text',
          redactTerms: [secretTerm, ''],
        });

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toMatch(/secret/i);
    });

    it('maps an LLM failure through the LlmError filter', async () => {
      profile.ingestCv.mockRejectedValue(
        new LlmError(
          'rate_limited',
          'Gemini embedContent failed: rate_limited',
        ),
      );

      const res = await http()
        .post('/profile/cv')
        .send({ label: 'me', text: CV });

      expect(res.status).toBe(429);
      expect(res.body).toEqual({
        statusCode: 429,
        error: 'llm_error',
        kind: 'rate_limited',
        message: 'Gemini embedContent failed: rate_limited',
      });
    });
  });

  describe('POST /profile/cv/preview', () => {
    const preview = {
      redactedText: 'SUMMARY\nBackend engineer. [EMAIL]',
      redactions: { email: 1, phone: 0, url: 0, term: 2 },
      chunkCount: 3,
    };

    it('returns 200 with the preview and passes only the trimmed text and terms', async () => {
      profile.previewCv.mockResolvedValue(preview);

      const res = await http()
        .post('/profile/cv/preview')
        .send({
          label: ' me ',
          text: `  ${CV}  `,
          redactTerms: ['Ann Doe'],
          profile: { countryCode: 'ar' },
        });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(preview);
      expect(profile.previewCv).toHaveBeenCalledWith({
        text: CV.trim(),
        redactTerms: ['Ann Doe'],
      });
      expect(profile.ingestCv).not.toHaveBeenCalled();
    });

    it('defaults redactTerms to an empty list', async () => {
      profile.previewCv.mockResolvedValue(preview);

      await http()
        .post('/profile/cv/preview')
        .send({ label: 'me', text: CV })
        .expect(200);

      expect(profile.previewCv).toHaveBeenCalledWith({
        text: CV.trim(),
        redactTerms: [],
      });
    });

    it('is not captured by a param route', async () => {
      profile.previewCv.mockResolvedValue(preview);

      await http()
        .post('/profile/cv/preview')
        .send({ label: 'me', text: CV })
        .expect(200);

      expect(profile.search).not.toHaveBeenCalled();
    });

    it.each([
      ['missing label', { text: CV }, /^label: /],
      ['label over 80 chars', { label: 'a'.repeat(81), text: CV }, /^label: /],
      ['missing text', { label: 'me' }, /^text: /],
      [
        'text under 200 chars',
        { label: 'me', text: 'x'.repeat(199) },
        /^text: /,
      ],
      [
        'text over 30000 chars',
        { label: 'me', text: 'x'.repeat(30001) },
        /^text: /,
      ],
      [
        'more than 20 terms',
        {
          label: 'me',
          text: CV,
          redactTerms: Array.from({ length: 21 }, (_, i) => `t${i}`),
        },
        /^redactTerms/,
      ],
      [
        'a term over 200 chars',
        { label: 'me', text: CV, redactTerms: ['x'.repeat(201)] },
        /^redactTerms/,
      ],
      [
        'a 3-letter country code',
        { label: 'me', text: CV, profile: { countryCode: 'ARG' } },
        /^profile/,
      ],
      [
        'an invalid authorized code',
        { label: 'me', text: CV, profile: { authorizedCountries: ['X'] } },
        /^profile/,
      ],
      [
        'an offset below UTC-12',
        { label: 'me', text: CV, profile: { utcOffsetMinutes: -721 } },
        /^profile/,
      ],
      [
        'an offset above UTC+14',
        { label: 'me', text: CV, profile: { utcOffsetMinutes: 841 } },
        /^profile/,
      ],
    ])(
      'returns the same 400 as the ingest for %s',
      async (_l, body, pattern) => {
        const preview = await http().post('/profile/cv/preview').send(body);
        const ingest = await http().post('/profile/cv').send(body);

        expect(preview.status).toBe(400);
        expect(preview.body).toEqual(ingest.body);
        expect(preview.body.message).toEqual([expect.stringMatching(pattern)]);
        expect(profile.previewCv).not.toHaveBeenCalled();
      },
    );

    it('never echoes the text or the terms in a validation error', async () => {
      const res = await http()
        .post('/profile/cv/preview')
        .send({
          label: 'me',
          text: 'short secret text',
          redactTerms: ['Secret Person Name', ''],
        });

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toMatch(/secret/i);
    });
  });

  describe('GET /profile/:candidateId/evidence', () => {
    it('returns 200 with the evidence list', async () => {
      const body = {
        count: 1,
        evidence: [{ id: 'e1', source: 'S', text: 'T' }],
      };
      profile.listEvidence.mockResolvedValue(body);

      const res = await http().get(`/profile/${ID}/evidence`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(body);
      expect(profile.listEvidence).toHaveBeenCalledWith(ID);
    });

    it('returns 404 for an unknown candidate and 400 for an invalid uuid', async () => {
      profile.listEvidence.mockRejectedValue(new NotFoundException('nope'));

      await http().get(`/profile/${ID}/evidence`).expect(404);
      await http().get('/profile/not-a-uuid/evidence').expect(400);
    });
  });

  describe('POST /profile/:candidateId/search', () => {
    it('returns 200 and defaults the limit to 3', async () => {
      const body = {
        results: [{ id: 'e1', source: 'S', text: 'T', distance: 0.1 }],
      };
      profile.search.mockResolvedValue(body);

      const res = await http()
        .post(`/profile/${ID}/search`)
        .send({ query: '  message queues  ' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(body);
      expect(profile.search).toHaveBeenCalledWith(ID, 'message queues', 3);
    });

    it('passes an explicit limit, accepting 1 and 10', async () => {
      profile.search.mockResolvedValue({ results: [] });

      await http()
        .post(`/profile/${ID}/search`)
        .send({ query: 'q', limit: 1 })
        .expect(200);
      await http()
        .post(`/profile/${ID}/search`)
        .send({ query: 'q', limit: 10 })
        .expect(200);

      expect(profile.search).toHaveBeenNthCalledWith(1, ID, 'q', 1);
      expect(profile.search).toHaveBeenNthCalledWith(2, ID, 'q', 10);
    });

    it.each([
      ['missing query', {}, /^query: /],
      ['blank query', { query: '   ' }, /^query: /],
      ['query over 500 chars', { query: 'q'.repeat(501) }, /^query: /],
      ['limit 0', { query: 'q', limit: 0 }, /^limit: /],
      ['limit 11', { query: 'q', limit: 11 }, /^limit: /],
      ['fractional limit', { query: 'q', limit: 2.5 }, /^limit: /],
      ['string limit', { query: 'q', limit: '3' }, /^limit: /],
    ])('returns 400 for %s', async (_label, body, pattern) => {
      const res = await http().post(`/profile/${ID}/search`).send(body);

      expect(res.status).toBe(400);
      expect(res.body.message).toEqual([expect.stringMatching(pattern)]);
      expect(profile.search).not.toHaveBeenCalled();
    });

    it('returns 400 for an invalid uuid and maps 404 and LLM errors', async () => {
      await http()
        .post('/profile/nope/search')
        .send({ query: 'q' })
        .expect(400);

      profile.search.mockRejectedValueOnce(new NotFoundException('nope'));
      await http()
        .post(`/profile/${ID}/search`)
        .send({ query: 'q' })
        .expect(404);

      profile.search.mockRejectedValueOnce(new LlmError('unavailable', 'down'));
      await http()
        .post(`/profile/${ID}/search`)
        .send({ query: 'q' })
        .expect(502);
    });
  });

  describe('DELETE /profile/:candidateId', () => {
    it('returns 204 with no body', async () => {
      profile.remove.mockResolvedValue(undefined);

      const res = await http().delete(`/profile/${ID}`);

      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(profile.remove).toHaveBeenCalledWith(ID);
    });

    it('returns 404 for an unknown candidate and 400 for an invalid uuid', async () => {
      profile.remove.mockRejectedValue(new NotFoundException('nope'));

      await http().delete(`/profile/${ID}`).expect(404);
      await http().delete('/profile/not-a-uuid').expect(400);
    });
  });

  describe('candidate attributes', () => {
    const profileBody = {
      countryCode: 'ar',
      authorizedCountries: ['ar', ' US ', 'AR'],
      utcOffsetMinutes: -180,
    };
    const normalized = {
      countryCode: 'AR',
      authorizedCountries: ['AR', 'US'],
      utcOffsetMinutes: -180,
    };

    it('POST /profile/cv passes a normalized profile to the service', async () => {
      profile.ingestCv.mockResolvedValue({ candidateId: ID });

      await http()
        .post('/profile/cv')
        .send({ label: 'me', text: CV, profile: profileBody })
        .expect(201);

      expect(profile.ingestCv).toHaveBeenCalledWith(
        expect.objectContaining({ profile: normalized }),
      );
    });

    it('POST /profile/cv accepts nulls to clear and partial profiles', async () => {
      profile.ingestCv.mockResolvedValue({ candidateId: ID });

      await http()
        .post('/profile/cv')
        .send({ label: 'me', text: CV, profile: { countryCode: null } })
        .expect(201);

      expect(profile.ingestCv).toHaveBeenCalledWith(
        expect.objectContaining({ profile: { countryCode: null } }),
      );
    });

    it.each([
      ['a 3-letter country code', { countryCode: 'ARG' }],
      ['a numeric country code', { countryCode: '12' }],
      ['a non-string country code', { countryCode: 5 }],
      ['an invalid authorized code', { authorizedCountries: ['AR', 'X'] }],
      [
        'too many authorized countries',
        { authorizedCountries: Array.from({ length: 31 }, () => 'AR') },
      ],
      [
        'authorized countries that are not a list',
        { authorizedCountries: 'AR' },
      ],
      ['a fractional offset', { utcOffsetMinutes: -180.5 }],
      ['an offset below UTC-12', { utcOffsetMinutes: -721 }],
      ['an offset above UTC+14', { utcOffsetMinutes: 841 }],
      ['an offset as a string', { utcOffsetMinutes: '-180' }],
    ])('POST /profile/cv rejects %s with 400', async (_name, profileInput) => {
      const res = await http()
        .post('/profile/cv')
        .send({ label: 'me', text: CV, profile: profileInput });

      expect(res.status).toBe(400);
      expect(profile.ingestCv).not.toHaveBeenCalled();
    });

    it('PATCH /profile/:id updates the attributes and returns the profile', async () => {
      const updated = { candidateId: ID, ...normalized };
      profile.updateProfile.mockResolvedValue(updated);

      const res = await http().patch(`/profile/${ID}`).send(profileBody);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(updated);
      expect(profile.updateProfile).toHaveBeenCalledWith(ID, normalized);
    });

    it('PATCH /profile/:id accepts one attribute and nulls', async () => {
      profile.updateProfile.mockResolvedValue({});

      await http()
        .patch(`/profile/${ID}`)
        .send({ utcOffsetMinutes: null })
        .expect(200);

      expect(profile.updateProfile).toHaveBeenCalledWith(ID, {
        utcOffsetMinutes: null,
      });
    });

    it('PATCH /profile/:id maps an unknown candidate to 404', async () => {
      profile.updateProfile.mockRejectedValue(new NotFoundException('nope'));

      await http()
        .patch(`/profile/${ID}`)
        .send({ countryCode: 'AR' })
        .expect(404);
    });

    it('PATCH /profile/:id rejects an invalid uuid, an empty body and invalid values with 400', async () => {
      await http()
        .patch('/profile/not-a-uuid')
        .send({ countryCode: 'AR' })
        .expect(400);
      await http().patch(`/profile/${ID}`).send({}).expect(400);
      await http()
        .patch(`/profile/${ID}`)
        .send({ countryCode: 'ARG' })
        .expect(400);
      await http()
        .patch(`/profile/${ID}`)
        .send({ utcOffsetMinutes: 9999 })
        .expect(400);

      expect(profile.updateProfile).not.toHaveBeenCalled();
    });
  });
});
