import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateJobsTable1797005115112 implements MigrationInterface {
  name = 'CreateJobsTable1797005115112';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "jobs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "raw_text" text NOT NULL,
        "requirements" jsonb NOT NULL,
        "model" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_jobs_id" PRIMARY KEY ("id")
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "jobs"`);
  }
}
