import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from '../config/env.schema.js';
import { LlmError } from '../llm/llm.error.js';
import { LlmModule } from '../llm/llm.module.js';
import {
  compareExpectations,
  expectedSchema,
} from '../jobs/fixture-expectations.js';
import { JobExtractionService } from '../jobs/job-extraction.service.js';

const FIXTURES_DIR = join(import.meta.dirname, '../../test/fixtures/jobs');

// Same ConfigModule setup as AppModule (loads and validates the user's config)
// but without the database: only the LLM and the extraction service.
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    LlmModule,
  ],
  providers: [JobExtractionService],
})
class FixturesModule {}

interface Row {
  fixture: string;
  usOnly: string;
  authRequired: string;
  workModel: string;
  employmentType: string;
  minYears: string;
  requirements: string;
  dropped: string;
  match: string;
}

const COLUMNS: [keyof Row, string][] = [
  ['fixture', 'fixture'],
  ['usOnly', 'usOnly'],
  ['authRequired', 'authReq'],
  ['workModel', 'workModel'],
  ['employmentType', 'empType'],
  ['minYears', 'minYears'],
  ['requirements', '#reqs'],
  ['dropped', 'dropped'],
  ['match', 'match'],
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

const show = (value: boolean | number | null) =>
  value === null ? 'null' : String(value);

async function main(): Promise<number> {
  // Optional fixture names as arguments limit the run (saves free-tier quota).
  const only = process.argv.slice(2);
  const names = readdirSync(FIXTURES_DIR)
    .filter((file) => file.endsWith('.txt'))
    .map((file) => file.replace(/\.txt$/, ''))
    .filter((name) => only.length === 0 || only.includes(name))
    .sort();
  if (names.length === 0) throw new Error('No fixtures selected');

  const app = await NestFactory.createApplicationContext(FixturesModule, {
    logger: ['error', 'warn'],
  });
  const rows: Row[] = [];
  const details: string[] = [];
  let failures = 0;
  try {
    const extraction = app.get(JobExtractionService);
    for (const name of names) {
      const text = readFileSync(join(FIXTURES_DIR, `${name}.txt`), 'utf8');
      const expected = expectedSchema.parse(
        JSON.parse(
          readFileSync(join(FIXTURES_DIR, `${name}.expected.json`), 'utf8'),
        ),
      );
      try {
        const result = await extraction.extract(text);
        const r = result.requirements;
        const mismatches = compareExpectations(r, expected);
        if (mismatches.length > 0) failures++;
        rows.push({
          fixture: name,
          usOnly: show(r.location.usOnly),
          authRequired: show(r.workAuthorization.required),
          workModel: r.workModel,
          employmentType: r.employmentType,
          minYears: show(r.minYearsExperience),
          requirements: String(r.requirements.length),
          dropped: String(result.droppedUngrounded),
          match:
            mismatches.length === 0 ? 'OK' : `MISMATCH (${mismatches.length})`,
        });
        for (const mismatch of mismatches) {
          details.push(`${name}: ${mismatch}`);
        }
      } catch (error) {
        failures++;
        // LlmError messages never contain the API key.
        const message =
          error instanceof LlmError
            ? `${error.kind}: ${error.message}`
            : error instanceof Error
              ? error.message
              : 'unknown error';
        rows.push({
          fixture: name,
          usOnly: '-',
          authRequired: '-',
          workModel: '-',
          employmentType: '-',
          minYears: '-',
          requirements: '-',
          dropped: '-',
          match: 'ERROR',
        });
        details.push(`${name}: extraction failed — ${message}`);
      }
    }
  } finally {
    await app.close();
  }

  console.log('');
  printTable(rows);
  if (details.length > 0) {
    console.log('\nMismatches:');
    for (const detail of details) console.log(`  ${detail}`);
  }
  console.log(
    failures === 0
      ? `\nAll ${rows.length} fixtures match their expected key facts.`
      : `\n${failures} of ${rows.length} fixtures do not match.`,
  );
  return failures === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  const detail = error instanceof Error ? error.message : 'unknown error';
  console.error(`\nextract:fixtures FAILED — ${detail}`);
  process.exitCode = 1;
}
