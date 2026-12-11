import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from './typeorm.options.js';

/**
 * Data source for the TypeORM CLI (`npm run migration:*`). It reads
 * DATABASE_URL from the process environment; when the shell did not provide
 * it, it falls back to the local config file through Node's loader, which
 * never overrides variables already set.
 */
if (process.env.DATABASE_URL === undefined) {
  try {
    process.loadEnvFile();
  } catch {
    // No config file: the check below reports the missing variable.
  }
}

const url = process.env.DATABASE_URL;
if (url === undefined || url === '') {
  throw new Error(
    'DATABASE_URL is not set. Provide it in the shell, for example: DATABASE_URL=postgres://jfc:jfc@localhost:5432/jfc npm run migration:run',
  );
}

export default new DataSource(buildTypeOrmOptions(url, false));
