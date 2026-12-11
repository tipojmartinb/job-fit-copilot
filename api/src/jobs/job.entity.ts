import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { JobRequirements } from './job-requirements.schema.js';

/**
 * A job posting and the schema-validated requirements extracted from it.
 * Column types are explicit because Vitest does not emit decorator metadata.
 * The table is created by a migration (synchronize is off, ADR-018).
 */
@Entity({ name: 'jobs' })
export class Job {
  // gen_random_uuid() through `uuidExtension: 'pgcrypto'` (see typeorm.options.ts).
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'raw_text', type: 'text' })
  rawText!: string;

  @Column({ type: 'jsonb' })
  requirements!: JobRequirements;

  @Column({ type: 'text' })
  model!: string;

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  createdAt!: Date;
}
