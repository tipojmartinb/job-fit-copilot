import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Job } from '../jobs/job.entity.js';
import { Candidate } from '../profile/candidate.entity.js';

/**
 * A stored match of a job against a candidate (ADR-023). `result` holds the
 * whole response of `POST /jobs/:jobId/match` except its `matchId`, which is
 * this row's id. Column types are explicit because Vitest does not emit
 * decorator metadata; the table is created by a migration (ADR-018). The index
 * is created `created_at DESC` in the migration: "latest match" reads it.
 */
@Entity({ name: 'matches' })
@Index('IDX_matches_job_candidate_created', [
  'jobId',
  'candidateId',
  'createdAt',
])
export class Match {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'job_id', type: 'uuid' })
  jobId!: string;

  @ManyToOne(() => Job, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'job_id',
    foreignKeyConstraintName: 'FK_matches_job_id',
  })
  job?: Job;

  @Column({ name: 'candidate_id', type: 'uuid' })
  candidateId!: string;

  @ManyToOne(() => Candidate, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'candidate_id',
    foreignKeyConstraintName: 'FK_matches_candidate_id',
  })
  candidate?: Candidate;

  @Column({ type: 'jsonb' })
  result!: Record<string, unknown>;

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  createdAt!: Date;
}
