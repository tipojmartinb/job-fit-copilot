import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env.schema.js';
import { DatabaseModule } from '../database/database.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { JobsService } from '../jobs/jobs.service.js';
import { LlmError } from '../llm/llm.error.js';
import { LlmModule } from '../llm/llm.module.js';
import { checkMatchExpectations } from '../matching/fixture-checks.js';
import { MatchingModule } from '../matching/matching.module.js';
import { MatchingService } from '../matching/matching.service.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ProfileService } from '../profile/profile.service.js';
import { parseMatchFixturesArgs } from './match-fixtures.args.js';

const FIXTURES_DIR = join(import.meta.dirname, '../../test/fixtures/jobs');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Usage: npm run match:fixtures -- [fixture-name ...] [--candidate <label-or-id>] [--keep] [--details]
 *
 * For each synthetic job fixture: real requirement extraction, then a real
 * match against an already ingested candidate (default label
 * `synthetic-alex`, see `npm run ingest:cv`), then a compact table and the
 * documented expectations (src/matching/fixture-checks.ts). Makes real Gemini
 * calls (free tier): 3 per fixture (extraction, one batch of query
 * embeddings, one judgment). Uses only the synthetic fixtures; prints no CV
 * text. The jobs and matches it creates are deleted at the end unless --keep.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DatabaseModule,
    LlmModule,
    JobsModule,
    ProfileModule,
    MatchingModule,
  ],
})
class MatchFixturesModule {}

interface Row {
  fixture: string;
  flags: string;
  verdicts: string;
  score: string;
  recommendation: string;
  check: string;
}

const COLUMNS: [keyof Row, string][] = [
  ['fixture', 'fixture'],
  ['flags', 'flags'],
  ['verdicts', 'cov/par/mis'],
  ['score', 'scorePct'],
  ['recommendation', 'recommendation'],
  ['check', 'expectations'],
];

function printTable(rows: Row[]): void {
  const widths = COLUMNS.map(([key, title]) =>
    Math.max(title.length, ...rows.map((row) => row[key].length)),
  );
  const line = (cells: string[]) =>
    cells.map((cell, i) => cell.padEnd(widths[i]!)).join('  ');
  console.log(line(COLUMNS.map(([, title]) => title)));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of rows) console.log(line(COLUMNS.map(([key]) => row[key])));
}

async function main(): Promise<number> {
  const args = parseMatchFixturesArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(args.message);
    return 2;
  }
  const available = readdirSync(FIXTURES_DIR)
    .filter((file) => file.endsWith('.txt'))
    .map((file) => file.replace(/\.txt$/, ''))
    .sort();
  const names =
    args.fixtures.length === 0
      ? available
      : available.filter((name) => args.fixtures.includes(name));
  if (names.length === 0 || names.length < args.fixtures.length) {
    console.error(`Unknown fixture. Available: ${available.join(', ')}`);
    return 2;
  }

  const app = await NestFactory.createApplicationContext(MatchFixturesModule, {
    logger: ['error', 'warn'],
  });
  const createdJobs: string[] = [];
  const rows: Row[] = [];
  const details: string[] = [];
  let failures = 0;
  try {
    const dataSource = app.get(DataSource);
    const [found] = UUID.test(args.candidate)
      ? [{ id: args.candidate }]
      : ((await dataSource.query(
          'SELECT id FROM candidates WHERE label = $1 ORDER BY created_at ASC, id ASC LIMIT 1',
          [args.candidate],
        )) as { id: string }[]);
    if (found === undefined) {
      console.error(
        'Candidate not found. Ingest one first with `npm run ingest:cv` (see api/README.md).',
      );
      return 2;
    }
    const candidateId = found.id;
    const profile = await app.get(ProfileService).getProfile(candidateId);
    console.log(
      `candidate: country=${profile.countryCode ?? '-'} authorized=[${profile.authorizedCountries.join(',')}] utcOffsetMinutes=${profile.utcOffsetMinutes ?? '-'}`,
    );

    const jobs = app.get(JobsService);
    const matching = app.get(MatchingService);
    for (const name of names) {
      const text = readFileSync(join(FIXTURES_DIR, `${name}.txt`), 'utf8');
      try {
        const job = await jobs.create(text);
        createdJobs.push(job.id);
        const result = await matching.match(job.id, candidateId);
        const mismatches = checkMatchExpectations(name, result);
        if (mismatches.length > 0) failures++;
        const { summary } = result;
        rows.push({
          fixture: name,
          flags:
            result.flags.map((f) => `${f.code}:${f.severity}`).join(', ') ||
            '-',
          verdicts: `${summary.covered}/${summary.partial}/${summary.missing}`,
          score: summary.scorePct === null ? 'null' : String(summary.scorePct),
          recommendation: summary.recommendation,
          check:
            mismatches.length === 0 ? 'OK' : `MISMATCH (${mismatches.length})`,
        });
        for (const mismatch of mismatches) details.push(`${name}: ${mismatch}`);
        if (args.details) {
          for (const f of result.flags) {
            details.push(
              `${name}: flag ${f.code} (${f.severity}) — ${f.source}`,
            );
          }
          for (const r of result.requirements) {
            details.push(
              `${name}: [${r.index}] ${r.name} (${r.importance}) -> ${r.verdict}, cited ${r.citedEvidenceIds.length}, closest ${r.evidence[0]?.distance.toFixed(3) ?? '-'}`,
            );
          }
          details.push(
            `${name}: downgradedUngrounded=${result.meta.downgradedUngrounded} elapsedMs=${result.meta.elapsedMs}`,
          );
        }
      } catch (error) {
        failures++;
        // LlmError messages never contain the API key or CV text.
        const message =
          error instanceof LlmError
            ? `${error.kind}: ${error.message}`
            : error instanceof Error
              ? error.name
              : 'unknown error';
        rows.push({
          fixture: name,
          flags: '-',
          verdicts: '-',
          score: '-',
          recommendation: '-',
          check: 'ERROR',
        });
        details.push(`${name}: failed — ${message}`);
      }
    }
  } finally {
    if (!args.keep && createdJobs.length > 0) {
      // Matches go with their job (ON DELETE CASCADE).
      await app
        .get(DataSource)
        .query('DELETE FROM jobs WHERE id = ANY($1)', [createdJobs]);
    }
    await app.close();
  }

  console.log('');
  printTable(rows);
  if (details.length > 0) {
    console.log('\nDetails:');
    for (const detail of details) console.log(`  ${detail}`);
  }
  console.log(
    failures === 0
      ? `\nAll ${rows.length} fixtures meet their expectations.`
      : `\n${failures} of ${rows.length} fixtures do not meet their expectations or failed.`,
  );
  if (args.keep) console.log(`Kept jobs: ${createdJobs.length}`);
  return failures === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  const detail = error instanceof Error ? error.name : 'unknown error';
  console.error(`\nmatch:fixtures FAILED — ${detail}`);
  process.exitCode = 1;
}
