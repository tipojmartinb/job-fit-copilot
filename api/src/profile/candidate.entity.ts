import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A person whose CV was ingested. `label` is a free-form name the caller
 * picks (for example "me"); re-ingesting the same label replaces its evidence.
 * The three attribute columns feed the deterministic flags (ADR-022).
 * Column types are explicit because Vitest does not emit decorator metadata.
 * The table is created by a migration (synchronize is off, ADR-018).
 */
@Entity({ name: 'candidates' })
export class Candidate {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text' })
  label!: string;

  /** ISO-3166 alpha-2 of the country where the candidate lives; null = unknown. */
  @Column({ name: 'country_code', type: 'text', nullable: true })
  countryCode!: string | null;

  /** ISO-3166 alpha-2 of every country the candidate may work in. */
  @Column({
    name: 'authorized_countries',
    type: 'text',
    array: true,
    nullable: true,
    default: () => "'{}'",
  })
  authorizedCountries!: string[] | null;

  /** UTC offset of the candidate's time zone in minutes (UTC-3 is -180). */
  @Column({ name: 'utc_offset_minutes', type: 'int', nullable: true })
  utcOffsetMinutes!: number | null;

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  createdAt!: Date;
}
