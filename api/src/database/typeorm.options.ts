import type { DataSourceOptions } from 'typeorm';
import { Job } from '../jobs/job.entity.js';
import { Match } from '../matching/match.entity.js';
import { Candidate } from '../profile/candidate.entity.js';
import { Evidence } from '../profile/evidence.entity.js';
import { migrations } from './migrations/index.js';

/**
 * TypeORM options shared by the app and the migration CLI (data-source.ts).
 * `synchronize` stays off: the schema only changes through migrations, which
 * run on start only when `runMigrationsOnStart` is true (ADR-018).
 */
export function buildTypeOrmOptions(
  url: string,
  runMigrationsOnStart: boolean,
) {
  return {
    type: 'postgres',
    url,
    synchronize: false,
    // `uuid` ids default to the built-in gen_random_uuid() (Postgres 13+); no
    // extension is installed on connect.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    entities: [Job, Candidate, Evidence, Match],
    migrations,
    migrationsRun: runMigrationsOnStart,
  } satisfies DataSourceOptions;
}
