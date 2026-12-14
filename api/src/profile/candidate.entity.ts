import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A person whose CV was ingested. `label` is a free-form name the caller
 * picks (for example "me"); re-ingesting the same label replaces its evidence.
 * Column types are explicit because Vitest does not emit decorator metadata.
 * The table is created by a migration (synchronize is off, ADR-018).
 */
@Entity({ name: 'candidates' })
export class Candidate {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text' })
  label!: string;

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  createdAt!: Date;
}
