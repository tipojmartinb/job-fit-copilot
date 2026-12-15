import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { fakeEmbedding } from '../../test/support/fake-embeddings.js';
import {
  SYNTHETIC_CV_TEXT,
  SYNTHETIC_PII,
  SYNTHETIC_REDACT_TERMS,
} from '../../test/support/synthetic-cv.js';
import { LlmError } from '../llm/llm.error.js';
import type { LlmService } from '../llm/llm.service.js';
import { Candidate } from './candidate.entity.js';
import { Evidence } from './evidence.entity.js';
import { redact } from './pii-redactor.js';
import {
  MAX_CV_CHARS,
  MIN_CV_CHARS,
  ProfileService,
} from './profile.service.js';

const CANDIDATE_ID = '11111111-1111-4111-8111-111111111111';

function setup() {
  const calls: string[] = [];
  const embed = vi.fn(async (texts: string[]) => {
    calls.push('embed');
    return texts.map((text) => fakeEmbedding(text));
  });
  const manager = {
    query: vi.fn(async (sql: string) => {
      calls.push(sql.trim().split(/\s+/).slice(0, 3).join(' '));
      return [];
    }),
    findOne: vi.fn(async (): Promise<Candidate | null> => null),
    save: vi.fn(async (_target: unknown, entity: object) => ({
      ...entity,
      id: CANDIDATE_ID,
    })),
    delete: vi.fn(async () => {
      calls.push('delete evidence');
      return { affected: 0 };
    }),
    update: vi.fn(async () => {
      calls.push('update');
      return { affected: 1 };
    }),
  };
  const transaction = vi.fn(async (work: (m: typeof manager) => unknown) => {
    calls.push('begin');
    const result = await work(manager);
    calls.push('commit');
    return result;
  });
  const dataSource = { transaction, query: vi.fn() };
  const service = new ProfileService(
    { embed } as unknown as LlmService,
    dataSource as unknown as DataSource,
  );
  return { service, embed, manager, transaction, dataSource, calls };
}

const ingest = (
  service: ProfileService,
  overrides: Partial<Parameters<ProfileService['ingestCv']>[0]> = {},
) =>
  service.ingestCv({
    label: 'me',
    text: SYNTHETIC_CV_TEXT,
    redactTerms: SYNTHETIC_REDACT_TERMS,
    ...overrides,
  });

describe('ProfileService.ingestCv', () => {
  it('redacts, chunks, embeds as documents and persists in one transaction', async () => {
    const { service, embed, manager, transaction, calls } = setup();

    const result = await ingest(service);

    expect(result.candidateId).toBe(CANDIDATE_ID);
    expect(result.chunks).toBeGreaterThanOrEqual(12);
    expect(result.redactions).toEqual({
      email: 1,
      phone: 2,
      url: 2,
      term: expect.any(Number),
    });
    expect(result.redactions.term).toBeGreaterThanOrEqual(3);
    expect(Object.keys(result).sort()).toEqual([
      'candidateId',
      'chunks',
      'redactions',
    ]);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0]![1]).toEqual({ taskType: 'RETRIEVAL_DOCUMENT' });
    expect(transaction).toHaveBeenCalledTimes(1);
    // Embedding happens before the transaction (no open transaction while
    // waiting on the network), and the old evidence is deleted inside it.
    expect(calls.indexOf('embed')).toBeLessThan(calls.indexOf('begin'));
    expect(calls.indexOf('begin')).toBeLessThan(
      calls.indexOf('delete evidence'),
    );
    expect(calls.indexOf('delete evidence')).toBeLessThan(
      calls.findIndex((c) => c.startsWith('INSERT INTO')),
    );
    expect(calls.at(-1)).toBe('commit');
    const inserts = manager.query.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO evidence'),
    );
    expect(inserts).toHaveLength(result.chunks);
  });

  it('never passes PII to the embedder or the database', async () => {
    const { service, embed, manager } = setup();

    await ingest(service);

    const sent = JSON.stringify([embed.mock.calls, manager.query.mock.calls]);
    for (const secret of SYNTHETIC_PII) {
      expect(sent.toLowerCase()).not.toContain(secret.toLowerCase());
    }
    expect(sent).not.toContain('Springfield, Exampleland, ');
  });

  it('inserts with parameters and a vector literal, never interpolating data', async () => {
    const { service, manager } = setup();

    await ingest(service);

    const [sql, params] = manager.query.mock.calls.find(([text]) =>
      text.includes('INSERT INTO evidence'),
    )!;
    expect(sql).toContain('$4::vector');
    expect(sql).not.toMatch(/Northwind|RabbitMQ/);
    const [candidateId, source, text, literal] = params as string[];
    expect(candidateId).toBe(CANDIDATE_ID);
    expect(source).toContain('Header');
    expect(text.length).toBeGreaterThan(0);
    expect(literal).toMatch(/^\[-?[\d.e+-]+(,-?[\d.e+-]+){3071}\]$/);
  });

  it('creates the candidate when the label is new', async () => {
    const { service, manager } = setup();

    await ingest(service, { label: 'new person' });

    expect(manager.findOne).toHaveBeenCalledWith(Candidate, {
      where: { label: 'new person' },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    expect(manager.save).toHaveBeenCalledWith(Candidate, {
      label: 'new person',
    });
  });

  it('replaces the evidence of an existing label instead of adding duplicates', async () => {
    const { service, manager } = setup();
    manager.findOne.mockResolvedValue({
      id: CANDIDATE_ID,
      label: 'me',
      countryCode: null,
      authorizedCountries: [],
      utcOffsetMinutes: null,
      createdAt: new Date(),
    });

    const result = await ingest(service);

    expect(result.candidateId).toBe(CANDIDATE_ID);
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.delete).toHaveBeenCalledWith(Evidence, {
      candidateId: CANDIDATE_ID,
    });
  });

  it('serializes ingestion of the same label with an advisory lock', async () => {
    const { service, manager } = setup();

    await ingest(service, { label: 'me' });

    expect(manager.query.mock.calls[0]).toEqual([
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['me'],
    ]);
  });

  it.each([
    ['too short', 'x'.repeat(MIN_CV_CHARS - 1)],
    ['blank', ' '.repeat(500)],
    ['too long', 'x'.repeat(MAX_CV_CHARS + 1)],
  ])(
    'rejects text that is %s without calling the LLM or the database',
    async (_label, text) => {
      const { service, embed, transaction } = setup();

      const error = await ingest(service, { text }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as Error).message).toBe(
        `text must be between ${MIN_CV_CHARS} and ${MAX_CV_CHARS} characters`,
      );
      expect(embed).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('accepts the exact limits', async () => {
    const { service } = setup();
    const line = 'Built distributed systems with RabbitMQ and Kubernetes. ';

    await expect(
      ingest(service, { text: line.repeat(4).padEnd(MIN_CV_CHARS, 'x') }),
    ).resolves.toBeDefined();
    await expect(
      ingest(service, { text: line.repeat(600).slice(0, MAX_CV_CHARS) }),
    ).resolves.toBeDefined();
  });

  it('rejects text that yields no evidence', async () => {
    const { service, transaction } = setup();

    const error = await ingest(service, {
      text: `${'[EMAIL] | [PHONE] | [URL]\n'.repeat(12)}`,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(
      'No evidence could be extracted from the text',
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it('touches nothing when embedding fails', async () => {
    const { service, embed, transaction } = setup();
    embed.mockRejectedValue(new LlmError('rate_limited', 'Gemini failed'));

    await expect(ingest(service)).rejects.toBeInstanceOf(LlmError);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects vectors whose size does not match the column', async () => {
    const { service, embed, transaction } = setup();
    embed.mockImplementation(async (texts: string[]) =>
      texts.map(() => [0.1, 0.2]),
    );

    const error = await ingest(service).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe('invalid_output');
    expect((error as LlmError).message).toBe(
      'Embedding size 2 does not match the 3072 dimensions of the evidence table',
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rolls back (propagates) when persisting fails and never echoes the CV in the error', async () => {
    const { service, manager } = setup();
    manager.query.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO evidence')) throw new Error('db down');
      return [];
    });

    const error = await ingest(service).catch((e: unknown) => e);

    expect((error as Error).message).toBe('db down');
  });
});

describe('ProfileService.search', () => {
  it('embeds the redacted query as a query and runs a parameterized cosine search', async () => {
    const { service, embed, dataSource } = setup();
    dataSource.query
      .mockResolvedValueOnce([{ id: CANDIDATE_ID }])
      .mockResolvedValueOnce([
        { id: 'e1', source: 'S', text: 'T', distance: 0.25 },
      ]);

    const result = await service.search(
      CANDIDATE_ID,
      'kubernetes jane@example.com',
      3,
    );

    expect(embed).toHaveBeenCalledWith(['kubernetes [EMAIL]'], {
      taskType: 'RETRIEVAL_QUERY',
    });
    const [sql, params] = dataSource.query.mock.calls[1]!;
    expect(sql).toContain('embedding <=> $1::vector');
    expect(sql).toContain('WHERE candidate_id = $2');
    expect(sql).toMatch(
      /ORDER BY embedding <=> \$1::vector ASC, id ASC\s+LIMIT \$3/,
    );
    expect(params[1]).toBe(CANDIDATE_ID);
    expect(params[2]).toBe(3);
    expect(result).toEqual({
      results: [{ id: 'e1', source: 'S', text: 'T', distance: 0.25 }],
    });
  });

  it('throws 404 for an unknown candidate before calling the LLM', async () => {
    const { service, embed, dataSource } = setup();
    dataSource.query.mockResolvedValueOnce([]);

    await expect(service.search(CANDIDATE_ID, 'q', 3)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(embed).not.toHaveBeenCalled();
  });
});

describe('ProfileService.ingestCv with candidate attributes', () => {
  it('stores the given attributes on the candidate inside the same transaction', async () => {
    const { service, manager, calls } = setup();

    await ingest(service, {
      profile: {
        countryCode: 'AR',
        authorizedCountries: ['AR'],
        utcOffsetMinutes: -180,
      },
    });

    expect(manager.update).toHaveBeenCalledWith(
      Candidate,
      { id: CANDIDATE_ID },
      {
        countryCode: 'AR',
        authorizedCountries: ['AR'],
        utcOffsetMinutes: -180,
      },
    );
    expect(calls.indexOf('begin')).toBeLessThan(calls.indexOf('update'));
    expect(calls.indexOf('update')).toBeLessThan(calls.indexOf('commit'));
  });

  it('updates the attributes of an existing label and only the ones given', async () => {
    const { service, manager } = setup();
    manager.findOne.mockResolvedValue({
      id: CANDIDATE_ID,
      label: 'me',
      createdAt: new Date(),
    } as Candidate);

    await ingest(service, { profile: { utcOffsetMinutes: null } });

    expect(manager.update).toHaveBeenCalledWith(
      Candidate,
      { id: CANDIDATE_ID },
      { utcOffsetMinutes: null },
    );
  });

  it('leaves the attributes alone when no profile is given', async () => {
    const { service, manager } = setup();

    await ingest(service);
    await ingest(service, { profile: {} });

    expect(manager.update).not.toHaveBeenCalled();
  });

  it('keeps the ingest result unchanged', async () => {
    const { service } = setup();

    const result = await ingest(service, {
      profile: { countryCode: 'AR' },
    });

    expect(Object.keys(result).sort()).toEqual([
      'candidateId',
      'chunks',
      'redactions',
    ]);
  });
});

describe('ProfileService.getProfile and updateProfile', () => {
  const stored = {
    id: CANDIDATE_ID,
    label: 'me',
    countryCode: 'AR',
    authorizedCountries: ['AR'],
    utcOffsetMinutes: -180,
    createdAt: new Date(),
  };

  function repoSetup(row: object | null = stored) {
    const base = setup();
    const repo = {
      findOneBy: vi.fn(async () => row),
      update: vi.fn(async () => ({ affected: 1 })),
    };
    (base.dataSource as unknown as { getRepository: unknown }).getRepository =
      () => repo;
    return { ...base, repo };
  }

  it('returns the attributes, with an empty list when none are stored', async () => {
    const { service } = repoSetup({ ...stored, authorizedCountries: null });

    await expect(service.getProfile(CANDIDATE_ID)).resolves.toEqual({
      candidateId: CANDIDATE_ID,
      countryCode: 'AR',
      authorizedCountries: [],
      utcOffsetMinutes: -180,
    });
  });

  it('throws 404 for an unknown candidate', async () => {
    const { service, repo } = repoSetup(null);

    await expect(service.getProfile(CANDIDATE_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.updateProfile(CANDIDATE_ID, { countryCode: 'US' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('updates only the given attributes and returns the new profile', async () => {
    const { service, repo } = repoSetup();

    const profile = await service.updateProfile(CANDIDATE_ID, {
      countryCode: 'US',
      utcOffsetMinutes: null,
    });

    expect(repo.update).toHaveBeenCalledWith(
      { id: CANDIDATE_ID },
      { countryCode: 'US', utcOffsetMinutes: null },
    );
    expect(profile).toEqual({
      candidateId: CANDIDATE_ID,
      countryCode: 'US',
      authorizedCountries: ['AR'],
      utcOffsetMinutes: null,
    });
  });

  it('replaces the whole authorized list when it is given', async () => {
    const { service, repo } = repoSetup();

    const profile = await service.updateProfile(CANDIDATE_ID, {
      authorizedCountries: [],
    });

    expect(repo.update).toHaveBeenCalledWith(
      { id: CANDIDATE_ID },
      { authorizedCountries: [] },
    );
    expect(profile.authorizedCountries).toEqual([]);
  });

  it('does not write when nothing is given', async () => {
    const { service, repo } = repoSetup();

    await service.updateProfile(CANDIDATE_ID, {});

    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe('ProfileService.searchByVector', () => {
  it('runs the parameterized cosine search with the given vector and no LLM call', async () => {
    const { service, embed, dataSource } = setup();
    dataSource.query.mockResolvedValueOnce([
      { id: 'e1', source: 'S', text: 'T', distance: '0.25' },
    ]);

    const results = await service.searchByVector(
      CANDIDATE_ID,
      fakeEmbedding('kubernetes'),
      3,
    );

    expect(embed).not.toHaveBeenCalled();
    expect(dataSource.query).toHaveBeenCalledTimes(1);
    const [sql, params] = dataSource.query.mock.calls[0]!;
    expect(sql).toMatch(
      /ORDER BY embedding <=> \$1::vector ASC, id ASC\s+LIMIT \$3/,
    );
    expect(sql).toContain('WHERE candidate_id = $2');
    expect(params[0]).toMatch(/^\[.*\]$/);
    expect(params.slice(1)).toEqual([CANDIDATE_ID, 3]);
    expect(results).toEqual([
      { id: 'e1', source: 'S', text: 'T', distance: 0.25 },
    ]);
  });
});

describe('ProfileService.listCandidates', () => {
  it('lists candidates with their evidence count, newest first, and no CV text', async () => {
    const { service, dataSource } = setup();
    const createdAt = new Date('2026-02-03T04:05:06Z');
    dataSource.query.mockResolvedValue([
      { id: CANDIDATE_ID, label: 'me', evidenceCount: 20, createdAt },
    ]);

    const out = await service.listCandidates();

    expect(out).toEqual({
      candidates: [
        { id: CANDIDATE_ID, label: 'me', evidenceCount: 20, createdAt },
      ],
    });
    const sql = dataSource.query.mock.calls[0]![0] as string;
    expect(sql).toMatch(/LEFT JOIN evidence/);
    expect(sql).toMatch(/ORDER BY c\.created_at DESC/);
    expect(sql).not.toMatch(/embedding|e\.text|e\.source/);
  });

  it('keeps only the public fields of each row and counts as a number', async () => {
    const { service, dataSource } = setup();
    dataSource.query.mockResolvedValue([
      {
        id: CANDIDATE_ID,
        label: 'me',
        evidenceCount: '7',
        createdAt: new Date('2026-02-03T04:05:06Z'),
        country_code: 'AR',
      },
    ]);

    const { candidates } = await service.listCandidates();

    expect(Object.keys(candidates[0]!).sort()).toEqual([
      'createdAt',
      'evidenceCount',
      'id',
      'label',
    ]);
    expect(candidates[0]!.evidenceCount).toBe(7);
  });

  it('returns an empty list when nothing was ingested', async () => {
    const { service, dataSource } = setup();
    dataSource.query.mockResolvedValue([]);

    await expect(service.listCandidates()).resolves.toEqual({ candidates: [] });
  });
});

describe('ProfileService.previewCv', () => {
  const preview = (
    service: ProfileService,
    overrides: Partial<Parameters<ProfileService['previewCv']>[0]> = {},
  ) =>
    service.previewCv({
      text: SYNTHETIC_CV_TEXT,
      redactTerms: SYNTHETIC_REDACT_TERMS,
      ...overrides,
    });

  const TEXT = [
    'SUMMARY',
    'Backend engineer. Contact: ann.doe@example.com or +54 9 11 5555-0142.',
    'Profile at https://www.example.com/in/ann-doe and github.com/ann-doe.',
    'Lives at Calle Ficticia 4321. Also known as JOSÉ PÉREZ.',
    '',
    'EXPERIENCE',
    'Acme | Backend Engineer | 2019 – 2024',
    '- Built message queues with RabbitMQ and Kubernetes for a payments team.',
    '- Reduced deployment time by 40% with automated pipelines and tests.',
  ].join('\n');

  it('removes every kind of personal data and returns counts only', async () => {
    const { service } = setup();

    const result = await preview(service, {
      text: TEXT.padEnd(MIN_CV_CHARS, ' x'),
      redactTerms: ['Calle Ficticia 4321', 'jose perez'],
    });

    expect(result.redactedText).not.toMatch(/ann\.doe@|5555-0142|example\.com/);
    expect(result.redactedText).not.toMatch(/ann-doe|Ficticia|JOSÉ/);
    expect(result.redactedText).toContain('[EMAIL]');
    expect(result.redactedText).toContain('[PHONE]');
    expect(result.redactedText).toContain('[URL]');
    expect(result.redactedText).toContain('RabbitMQ and Kubernetes');
    expect(result.redactions).toEqual({ email: 1, phone: 1, url: 2, term: 2 });
    expect(Object.keys(result).sort()).toEqual([
      'chunkCount',
      'redactedText',
      'redactions',
    ]);
    expect(JSON.stringify(result.redactions)).not.toMatch(/ann|Ficticia/i);
  });

  it('matches terms ignoring case and accents', async () => {
    const { service } = setup();

    const result = await preview(service, {
      text: `${TEXT}\n${'Built things. '.repeat(20)}`,
      redactTerms: ['jose perez'],
    });

    expect(result.redactedText).not.toMatch(/josé|pérez/i);
    expect(result.redactions.term).toBe(1);
  });

  it('returns exactly the text and chunk count the ingest would use', async () => {
    const { service, embed } = setup();

    const result = await preview(service);
    await ingest(service);

    const embedded = (embed.mock.calls[0]![0] as string[]).length;
    expect(result.chunkCount).toBe(embedded);
    expect(result.chunkCount).toBeGreaterThanOrEqual(12);
    const redacted = redact(SYNTHETIC_CV_TEXT.trim(), {
      terms: SYNTHETIC_REDACT_TERMS,
    });
    expect(result.redactedText).toBe(redacted.text);
    expect(result.redactions).toEqual(redacted.counts);
    for (const secret of SYNTHETIC_PII) {
      expect(result.redactedText.toLowerCase()).not.toContain(
        secret.toLowerCase(),
      );
    }
  });

  it('never embeds, opens a transaction, locks or queries the database', async () => {
    const { service, embed, transaction, manager, dataSource } = setup();

    await preview(service);

    expect(embed).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(manager.query).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('defaults the terms to none', async () => {
    const { service } = setup();

    const result = await service.previewCv({ text: SYNTHETIC_CV_TEXT });

    expect(result.redactions.term).toBe(0);
  });

  it.each([
    ['too short', 'x'.repeat(MIN_CV_CHARS - 1)],
    ['blank', ' '.repeat(500)],
    ['too long', 'x'.repeat(MAX_CV_CHARS + 1)],
  ])('rejects text that is %s like the ingest', async (_label, text) => {
    const { service, embed } = setup();

    const error = await preview(service, { text }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(
      `text must be between ${MIN_CV_CHARS} and ${MAX_CV_CHARS} characters`,
    );
    expect(embed).not.toHaveBeenCalled();
  });

  it('rejects text that yields no evidence like the ingest', async () => {
    const { service } = setup();

    const error = await preview(service, {
      text: `${'[EMAIL] | [PHONE] | [URL]\n'.repeat(12)}`,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(
      'No evidence could be extracted from the text',
    );
  });
});
