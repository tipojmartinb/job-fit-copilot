import { getMetadataArgsStorage } from 'typeorm';
import { Candidate } from './candidate.entity.js';
import { Evidence } from './evidence.entity.js';

const storage = () => getMetadataArgsStorage();
const columnsOf = (target: object) =>
  Object.fromEntries(
    storage()
      .columns.filter((c) => c.target === target)
      .map((c) => [c.propertyName, c.options]),
  );

describe('Candidate entity', () => {
  it('maps to the candidates table with the migration columns', () => {
    expect(storage().tables.find((t) => t.target === Candidate)?.name).toBe(
      'candidates',
    );
    const columns = columnsOf(Candidate);

    expect(Object.keys(columns).sort()).toEqual([
      'authorizedCountries',
      'countryCode',
      'createdAt',
      'id',
      'label',
      'utcOffsetMinutes',
    ]);
    expect(columns.id).toMatchObject({ type: 'uuid', primary: true });
    expect(columns.label).toMatchObject({ type: 'text' });
    expect(columns.createdAt).toMatchObject({
      name: 'created_at',
      type: 'timestamptz',
    });
  });
});

describe('Candidate profile attributes', () => {
  it('maps the nullable attribute columns of the migration', () => {
    const columns = columnsOf(Candidate);

    expect(columns.countryCode).toMatchObject({
      name: 'country_code',
      type: 'text',
      nullable: true,
    });
    expect(columns.authorizedCountries).toMatchObject({
      name: 'authorized_countries',
      type: 'text',
      array: true,
      nullable: true,
    });
    expect(
      (columns.authorizedCountries as { default: () => string }).default(),
    ).toBe("'{}'");
    expect(columns.utcOffsetMinutes).toMatchObject({
      name: 'utc_offset_minutes',
      type: 'int',
      nullable: true,
    });
  });
});

describe('Evidence entity', () => {
  it('maps to the evidence table with the migration columns', () => {
    expect(storage().tables.find((t) => t.target === Evidence)?.name).toBe(
      'evidence',
    );
    const columns = columnsOf(Evidence);

    expect(Object.keys(columns).sort()).toEqual([
      'candidateId',
      'createdAt',
      'embedding',
      'id',
      'source',
      'text',
    ]);
    expect(columns.id).toMatchObject({ type: 'uuid', primary: true });
    expect(columns.candidateId).toMatchObject({
      name: 'candidate_id',
      type: 'uuid',
    });
    expect(columns.source).toMatchObject({ type: 'text' });
    expect(columns.text).toMatchObject({ type: 'text' });
    expect(columns.createdAt).toMatchObject({
      name: 'created_at',
      type: 'timestamptz',
    });
  });

  it('maps the vector column for drift checks but keeps it out of ORM reads and writes', () => {
    expect(columnsOf(Evidence).embedding).toMatchObject({
      type: 'vector',
      length: 3072,
      nullable: false,
      select: false,
      insert: false,
      update: false,
    });
  });

  it('deletes evidence with its candidate and indexes candidate_id', () => {
    const relation = storage().relations.find(
      (r) => r.target === Evidence && r.propertyName === 'candidate',
    );
    expect(relation?.options).toMatchObject({ onDelete: 'CASCADE' });
    expect(
      storage().indices.some(
        (i) =>
          i.target === Evidence &&
          JSON.stringify(i.columns) === '["candidateId"]',
      ),
    ).toBe(true);
  });
});
