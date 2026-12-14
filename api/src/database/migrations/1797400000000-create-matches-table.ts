import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stored match results (ADR-023): `POST /jobs/:jobId/match` computes and
 * inserts a row, `GET` reads the latest one. The whole result is one jsonb
 * document; rows go with their job or candidate (ON DELETE CASCADE).
 */
export class CreateMatchesTable1797400000000 implements MigrationInterface {
  name = 'CreateMatchesTable1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "matches" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "job_id" uuid NOT NULL,
        "candidate_id" uuid NOT NULL,
        "result" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_matches_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_matches_job_id" FOREIGN KEY ("job_id") REFERENCES "jobs" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_matches_candidate_id" FOREIGN KEY ("candidate_id") REFERENCES "candidates" ("id") ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_matches_job_candidate_created" ON "matches" ("job_id", "candidate_id", "created_at" DESC)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "matches"');
  }
}
