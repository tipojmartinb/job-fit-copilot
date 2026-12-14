import type { QueryRunner } from 'typeorm';
import { migrations } from './index.js';
import { CreateCandidatesAndEvidence1797200000000 } from './1797200000000-create-candidates-and-evidence.js';

/** Runs a migration direction against a fake runner and returns the SQL it issued. */
async function run(direction: 'up' | 'down'): Promise<string[]> {
  const statements: string[] = [];
  const queryRunner = {
    query: (sql: string) => {
      statements.push(sql);
      return Promise.resolve();
    },
  } as unknown as QueryRunner;
  await new CreateCandidatesAndEvidence1797200000000()[direction](queryRunner);
  return statements;
}

describe('CreateCandidatesAndEvidence migration', () => {
  it('is registered after the jobs migration', () => {
    expect(migrations).toContain(CreateCandidatesAndEvidence1797200000000);
    // Later migrations (candidate attributes, matches) follow it.
    expect(migrations.indexOf(CreateCandidatesAndEvidence1797200000000)).toBe(
      1,
    );
  });

  it('enables pgvector, creates both tables and a btree index, with no vector index', async () => {
    const statements = await run('up');
    const sql = statements.join('\n');

    expect(statements[0]).toBe('CREATE EXTENSION IF NOT EXISTS vector');
    expect(sql).toContain('CREATE TABLE "candidates"');
    expect(sql).toContain('CREATE TABLE "evidence"');
    expect(sql).toContain('"embedding" vector(3072) NOT NULL');
    expect(sql).toMatch(/REFERENCES "candidates" \("id"\) ON DELETE CASCADE/);
    expect(sql).toMatch(
      /CREATE INDEX "IDX_evidence_candidate_id" ON "evidence" \("candidate_id"\)/,
    );
    expect(sql).not.toMatch(/hnsw|ivfflat/i);
  });

  it('drops both tables on down and keeps the extension', async () => {
    const sql = (await run('down')).join('\n');

    expect(sql).toContain('DROP TABLE "evidence"');
    expect(sql).toContain('DROP TABLE "candidates"');
    expect(sql).not.toMatch(/DROP EXTENSION/);
  });
});
