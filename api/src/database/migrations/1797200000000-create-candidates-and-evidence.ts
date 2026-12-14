import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Candidates and their CV evidence with pgvector embeddings (ADR-019).
 * `CREATE EXTENSION` is part of the migration because CI service containers
 * do not run the docker init scripts. There is deliberately no vector index:
 * pgvector cannot index more than 2000 dimensions and gemini-embedding-001
 * has 3072, so search is an exact scan (fine for one CV).
 */
export class CreateCandidatesAndEvidence1797200000000 implements MigrationInterface {
  name = 'CreateCandidatesAndEvidence1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS vector');
    await queryRunner.query(
      `CREATE TABLE "candidates" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "label" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_candidates_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE TABLE "evidence" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "candidate_id" uuid NOT NULL,
        "source" text NOT NULL,
        "text" text NOT NULL,
        "embedding" vector(3072) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_evidence_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_evidence_candidate_id" FOREIGN KEY ("candidate_id") REFERENCES "candidates" ("id") ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_evidence_candidate_id" ON "evidence" ("candidate_id")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "evidence"');
    await queryRunner.query('DROP TABLE "candidates"');
  }
}
