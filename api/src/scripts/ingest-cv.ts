import { readFileSync } from 'node:fs';
import { BadRequestException, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { validateEnv } from '../config/env.schema.js';
import { DatabaseModule } from '../database/database.module.js';
import { LlmError } from '../llm/llm.error.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ProfileService } from '../profile/profile.service.js';
import { parseIngestArgs } from './ingest-cv.args.js';

/**
 * Usage: npm run ingest:cv -- <path-to-text-file> --label <label> [--redact "term" ...]
 *   [--country <ISO2>] [--authorized <ISO2> ...] [--utc-offset-minutes <n>]
 *
 * Ingests a plain-text CV through ProfileService: redaction, chunking,
 * embeddings and storage. Prints only the candidate id, the chunk count and
 * redaction counts, never any CV content. Keep real CVs under the git-ignored
 * `api/data/` folder.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DatabaseModule,
    ProfileModule,
  ],
})
class IngestCvModule {}

async function main(): Promise<number> {
  const args = parseIngestArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(args.message);
    return 2;
  }
  let text: string;
  try {
    text = readFileSync(args.file, 'utf8');
  } catch {
    console.error('Cannot read the input file. Check the path.');
    return 2;
  }
  if (args.redactTerms.length === 0) {
    console.error(
      'Warning: no --redact terms. Emails, phones and links are removed automatically, but your name and address are sent unless you pass them with --redact.',
    );
  }

  const app = await NestFactory.createApplicationContext(IngestCvModule, {
    logger: ['error', 'warn'],
  });
  try {
    const result = await app.get(ProfileService).ingestCv({
      label: args.label,
      text,
      redactTerms: args.redactTerms,
      profile: args.profile,
    });
    console.log(`candidateId: ${result.candidateId}`);
    console.log(`chunks: ${result.chunks}`);
    console.log(`redactions: ${JSON.stringify(result.redactions)}`);
    return 0;
  } finally {
    await app.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  // Only errors whose messages are known to be free of CV content are shown.
  const detail =
    error instanceof LlmError || error instanceof BadRequestException
      ? error.message
      : `unexpected ${error instanceof Error ? error.name : 'error'}`;
  console.error(`ingest:cv FAILED — ${detail}`);
  process.exitCode = 1;
}
