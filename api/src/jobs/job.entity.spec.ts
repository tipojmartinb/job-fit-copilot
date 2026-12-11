import { getMetadataArgsStorage } from 'typeorm';
import { Job } from './job.entity.js';

describe('Job entity', () => {
  const columns = () =>
    getMetadataArgsStorage().columns.filter((c) => c.target === Job);

  it('maps to the jobs table', () => {
    const table = getMetadataArgsStorage().tables.find((t) => t.target === Job);

    expect(table?.name).toBe('jobs');
  });

  it('maps the snake_case columns of the migration', () => {
    const byProperty = Object.fromEntries(
      columns().map((c) => [c.propertyName, c.options]),
    );

    expect(Object.keys(byProperty).sort()).toEqual([
      'createdAt',
      'id',
      'model',
      'rawText',
      'requirements',
    ]);
    expect(byProperty.id).toMatchObject({ type: 'uuid', primary: true });
    expect(
      getMetadataArgsStorage().generations.find(
        (g) => g.target === Job && g.propertyName === 'id',
      )?.strategy,
    ).toBe('uuid');
    expect(byProperty.rawText).toMatchObject({
      name: 'raw_text',
      type: 'text',
    });
    expect(byProperty.requirements).toMatchObject({ type: 'jsonb' });
    expect(byProperty.model).toMatchObject({ type: 'text' });
    expect(byProperty.createdAt).toMatchObject({
      name: 'created_at',
      type: 'timestamptz',
    });
  });
});
