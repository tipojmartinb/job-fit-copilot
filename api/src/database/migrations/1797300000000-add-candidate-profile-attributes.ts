import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Candidate attributes the deterministic flags need (ADR-022): where the
 * candidate lives, where they may work and their UTC offset. All optional:
 * existing candidates keep working and the flags report an incomplete profile
 * instead of guessing.
 */
export class AddCandidateProfileAttributes1797300000000 implements MigrationInterface {
  name = 'AddCandidateProfileAttributes1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "candidates"
        ADD "country_code" text,
        ADD "authorized_countries" text[] DEFAULT '{}',
        ADD "utc_offset_minutes" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "candidates"
        DROP COLUMN "utc_offset_minutes",
        DROP COLUMN "authorized_countries",
        DROP COLUMN "country_code"`,
    );
  }
}
