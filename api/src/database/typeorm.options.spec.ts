import { buildTypeOrmOptions } from './typeorm.options.js';
import { Job } from '../jobs/job.entity.js';
import { Match } from '../matching/match.entity.js';
import { Candidate } from '../profile/candidate.entity.js';
import { Evidence } from '../profile/evidence.entity.js';
import { migrations } from './migrations/index.js';

const URL = 'postgres://jfc:jfc@localhost:5432/jfc';

describe('buildTypeOrmOptions', () => {
  it('uses the given URL, never synchronizes and registers the migrations', () => {
    const options = buildTypeOrmOptions(URL, false);

    expect(options.type).toBe('postgres');
    expect(options.url).toBe(URL);
    expect(options.synchronize).toBe(false);
    expect(options.migrations).toEqual(migrations);
    expect(migrations.length).toBeGreaterThan(0);
  });

  it('does not run migrations on start unless asked', () => {
    expect(buildTypeOrmOptions(URL, false).migrationsRun).toBe(false);
    expect(buildTypeOrmOptions(URL, true).migrationsRun).toBe(true);
  });

  it('generates uuids with the built-in gen_random_uuid() and installs no extension', () => {
    const options = buildTypeOrmOptions(URL, false);

    expect(options.uuidExtension).toBe('pgcrypto');
    expect(options.installExtensions).toBe(false);
  });

  it('lists the entities explicitly', () => {
    const { entities } = buildTypeOrmOptions(URL, false);
    expect(entities).toEqual(
      expect.arrayContaining([Job, Candidate, Evidence, Match]),
    );
  });
});
