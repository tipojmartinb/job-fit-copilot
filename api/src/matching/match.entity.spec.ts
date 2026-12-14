import { getMetadataArgsStorage } from 'typeorm';
import { Candidate } from '../profile/candidate.entity.js';
import { Job } from '../jobs/job.entity.js';
import { Match } from './match.entity.js';

const storage = () => getMetadataArgsStorage();

describe('Match entity', () => {
  const columns = () =>
    Object.fromEntries(
      storage()
        .columns.filter((c) => c.target === Match)
        .map((c) => [c.propertyName, c.options]),
    );

  it('maps to the matches table with the migration columns', () => {
    expect(storage().tables.find((t) => t.target === Match)?.name).toBe(
      'matches',
    );
    const mapped = columns();

    expect(Object.keys(mapped).sort()).toEqual([
      'candidateId',
      'createdAt',
      'id',
      'jobId',
      'result',
    ]);
    expect(mapped.id).toMatchObject({ type: 'uuid', primary: true });
    expect(mapped.jobId).toMatchObject({ name: 'job_id', type: 'uuid' });
    expect(mapped.candidateId).toMatchObject({
      name: 'candidate_id',
      type: 'uuid',
    });
    expect(mapped.result).toMatchObject({ type: 'jsonb' });
    expect(mapped.createdAt).toMatchObject({
      name: 'created_at',
      type: 'timestamptz',
    });
  });

  it('deletes matches with their job and with their candidate', () => {
    const relation = (property: string) =>
      storage().relations.find(
        (r) => r.target === Match && r.propertyName === property,
      );

    const job = relation('job');
    const candidate = relation('candidate');
    expect(job?.options).toMatchObject({ onDelete: 'CASCADE' });
    expect((job!.type as () => unknown)()).toBe(Job);
    expect(candidate?.options).toMatchObject({ onDelete: 'CASCADE' });
    expect((candidate!.type as () => unknown)()).toBe(Candidate);
  });

  it('indexes (job_id, candidate_id, created_at)', () => {
    const index = storage().indices.find(
      (i) =>
        i.target === Match && i.name === 'IDX_matches_job_candidate_created',
    );
    expect(index?.columns).toEqual(['jobId', 'candidateId', 'createdAt']);
  });
});
