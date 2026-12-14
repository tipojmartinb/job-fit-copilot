import type { QueryRunner } from 'typeorm';
import { migrations } from './index.js';
import { AddCandidateProfileAttributes1797300000000 } from './1797300000000-add-candidate-profile-attributes.js';
import { CreateMatchesTable1797400000000 } from './1797400000000-create-matches-table.js';

type Migration = {
  up(q: QueryRunner): Promise<void>;
  down(q: QueryRunner): Promise<void>;
};

async function run(migration: Migration, direction: 'up' | 'down') {
  const statements: string[] = [];
  const queryRunner = {
    query: (sql: string) => {
      statements.push(sql);
      return Promise.resolve();
    },
  } as unknown as QueryRunner;
  await migration[direction](queryRunner);
  return statements.join('\n');
}

describe('AddCandidateProfileAttributes migration', () => {
  const migration = () => new AddCandidateProfileAttributes1797300000000();

  it('is registered after the candidates migration', () => {
    expect(migrations).toContain(AddCandidateProfileAttributes1797300000000);
    expect(
      migrations.indexOf(AddCandidateProfileAttributes1797300000000),
    ).toBeLessThan(migrations.indexOf(CreateMatchesTable1797400000000));
  });

  it('adds the three nullable columns with an empty default for the country list', async () => {
    const sql = await run(migration(), 'up');

    expect(sql).toContain('ALTER TABLE "candidates"');
    expect(sql).toMatch(/ADD "country_code" text(,|\s|$)/);
    expect(sql).toMatch(/ADD "authorized_countries" text\[\] DEFAULT '\{\}'/);
    expect(sql).toMatch(/ADD "utc_offset_minutes" integer/);
    expect(sql).not.toMatch(/NOT NULL/);
  });

  it('drops the columns on down', async () => {
    const sql = await run(migration(), 'down');

    expect(sql).toContain('DROP COLUMN "country_code"');
    expect(sql).toContain('DROP COLUMN "authorized_countries"');
    expect(sql).toContain('DROP COLUMN "utc_offset_minutes"');
  });
});

describe('CreateMatchesTable migration', () => {
  const migration = () => new CreateMatchesTable1797400000000();

  it('is the last registered migration', () => {
    expect(migrations.at(-1)).toBe(CreateMatchesTable1797400000000);
  });

  it('creates matches with cascading foreign keys and the lookup index', async () => {
    const sql = await run(migration(), 'up');

    expect(sql).toContain('CREATE TABLE "matches"');
    expect(sql).toMatch(/"id" uuid NOT NULL DEFAULT gen_random_uuid\(\)/);
    expect(sql).toMatch(/"result" jsonb NOT NULL/);
    expect(sql).toMatch(/"created_at" timestamptz NOT NULL DEFAULT now\(\)/);
    expect(sql).toMatch(
      /FOREIGN KEY \("job_id"\) REFERENCES "jobs" \("id"\) ON DELETE CASCADE/,
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("candidate_id"\) REFERENCES "candidates" \("id"\) ON DELETE CASCADE/,
    );
    expect(sql).toMatch(
      /CREATE INDEX "IDX_matches_job_candidate_created" ON "matches" \("job_id", "candidate_id", "created_at" DESC\)/,
    );
  });

  it('drops the table on down', async () => {
    expect(await run(migration(), 'down')).toContain('DROP TABLE "matches"');
  });
});
