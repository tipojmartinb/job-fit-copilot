import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Candidate } from './candidate.entity.js';

/** Dimension of gemini-embedding-001 vectors (verified on Day 1, ADR-019). */
export const EMBEDDING_DIMENSIONS = 3072;

/**
 * One piece of CV evidence: redacted text, where it came from, and its
 * embedding. The plain columns go through the ORM; vectors are written and
 * searched with raw SQL (ADR-005, ADR-019), so the `embedding` column is
 * mapped only so that `migration:generate` sees no schema drift: it is never
 * selected, inserted or updated through the ORM.
 */
@Entity({ name: 'evidence' })
export class Evidence {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_evidence_candidate_id')
  @Column({ name: 'candidate_id', type: 'uuid' })
  candidateId!: string;

  @ManyToOne(() => Candidate, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'candidate_id',
    foreignKeyConstraintName: 'FK_evidence_candidate_id',
  })
  candidate?: Candidate;

  @Column({ type: 'text' })
  source!: string;

  @Column({ type: 'text' })
  text!: string;

  @Column({
    type: 'vector',
    length: EMBEDDING_DIMENSIONS,
    nullable: false,
    select: false,
    insert: false,
    update: false,
  })
  embedding?: number[];

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  createdAt!: Date;
}
