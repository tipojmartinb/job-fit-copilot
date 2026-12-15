import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { validateEnv, type Env } from '../config/env.schema.js';
import { DatabaseModule } from '../database/database.module.js';
import { compareExpectations } from '../jobs/fixture-expectations.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { JobsService } from '../jobs/jobs.service.js';
import { LlmModule } from '../llm/llm.module.js';
import { LlmService } from '../llm/llm.service.js';
import { MatchingModule } from '../matching/matching.module.js';
import { MatchingService } from '../matching/matching.service.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ProfileService } from '../profile/profile.service.js';
import { parseEvalArgs } from './eval.args.js';
import { ModelRecorder, recordModels } from './eval-llm-recorder.js';
import {
  checkCandidateProfile,
  EVAL_CANDIDATE_LABEL,
  EvalConfigError,
  loadEvalFixtures,
} from './eval-fixtures.js';
import { buildReport, formatReport } from './eval-report.js';
import {
  classifyFailure,
  compareFixture,
  failedFixture,
  type FixtureEvaluation,
} from './eval-score.js';

const JOBS_DIR = join(import.meta.dirname, '../../test/fixtures/jobs');
/** Fixtures added for the evals; they live apart so that Day 2's set stays as is. */
const EVAL_DIR = join(JOBS_DIR, 'eval');

/**
 * Usage: npm run eval -- [--fixture <name> ...] [--json <path>] [--min-flags <0-100>] [--min-recommendation <0-100>]
 *
 * Runs every fixture (api/test/fixtures/jobs/ and its eval/ folder) through
 * the real pipeline, extraction then match, for the SYNTHETIC candidate only
 * (label `synthetic-alex`, see `npm run ingest:cv`), compares the outcome with
 * `<name>.eval.json` and prints a report (docs/DECISIONS.md, ADR-027).
 *
 * Makes real Gemini calls (free tier): 3 per fixture. The jobs and matches it
 * creates are deleted at the end. Exit code: 0 the deterministic checks (flags,
 * recommendation) meet the thresholds; 1 they do not; 2 the run could not be
 * completed (bad arguments or fixtures, LLM or database unavailable).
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
class EvalModule {}

async function main(): Promise<number> {
  const args = parseEvalArgs(process.argv.slice(2));
  if (!args.ok) {
    console.error(args.message);
    return 2;
  }
  const fixtures = loadEvalFixtures([JOBS_DIR, EVAL_DIR], args.fixtures);
  const thresholds = {
    minFlagsPct: args.minFlagsPct,
    minRecommendationPct: args.minRecommendationPct,
  };

  const app = await NestFactory.createApplicationContext(EvalModule, {
    logger: ['error', 'warn'],
  });
  const createdJobs: string[] = [];
  try {
    const dataSource = app.get(DataSource);
    const [found] = (await dataSource.query(
      'SELECT id FROM candidates WHERE label = $1 ORDER BY created_at ASC, id ASC LIMIT 1',
      [EVAL_CANDIDATE_LABEL],
    )) as { id: string }[];
    if (found === undefined) {
      console.error(
        `Candidate ${EVAL_CANDIDATE_LABEL} not found. Ingest it first (see "Real run on the fixtures" in api/README.md).`,
      );
      return 2;
    }
    const candidateId = found.id;
    const profile = await app.get(ProfileService).getProfile(candidateId);
    const profileProblems = checkCandidateProfile(profile);
    if (profileProblems.length > 0) {
      console.error(
        `Candidate ${EVAL_CANDIDATE_LABEL} does not have the attributes the expectations assume; re-ingest it with --country AR --authorized AR --utc-offset-minutes -180:\n  ${profileProblems.join('\n  ')}`,
      );
      return 2;
    }

    const recorder = new ModelRecorder();
    recordModels(app.get(LlmService), recorder);
    const jobs = app.get(JobsService);
    const matching = app.get(MatchingService);

    const evaluations: FixtureEvaluation[] = [];
    for (const fixture of fixtures) {
      recorder.begin(fixture.name);
      console.log(`Running ${fixture.name} ...`);
      try {
        const job = await jobs.create(fixture.text);
        createdJobs.push(job.id);
        const result = await matching.match(job.id, candidateId);
        evaluations.push(
          compareFixture(fixture.name, fixture.expected, {
            recommendation: result.summary.recommendation,
            flags: result.flags.map(({ code, severity }) => ({
              code,
              severity,
            })),
            scorePct: result.summary.scorePct,
            counts: {
              covered: result.summary.covered,
              partial: result.summary.partial,
              missing: result.summary.missing,
            },
            requirements: result.requirements.map((r) => ({
              name: r.name,
              importance: r.importance,
              verdict: r.verdict,
            })),
            extractionMismatches: compareExpectations(
              job.requirements,
              fixture.extraction,
            ),
            models: recorder.modelsFor(fixture.name),
          }),
        );
      } catch (error) {
        const failure = classifyFailure(error);
        if (failure.kind === 'infrastructure') {
          console.error(
            `\nEval aborted on ${fixture.name}: ${failure.message}`,
          );
          return 2;
        }
        evaluations.push(
          failedFixture(
            fixture.name,
            fixture.expected,
            failure.message,
            recorder.modelsFor(fixture.name),
          ),
        );
      }
    }

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    const report = buildReport({
      generatedAt: new Date().toISOString(),
      candidate: {
        label: EVAL_CANDIDATE_LABEL,
        countryCode: profile.countryCode,
        authorizedCountries: profile.authorizedCountries,
        utcOffsetMinutes: profile.utcOffsetMinutes,
      },
      configuredChain: [
        config.get('GEMINI_MODEL', { infer: true }),
        ...config.get('GEMINI_FALLBACK_MODELS', { infer: true }),
      ],
      embeddingModel: config.get('GEMINI_EMBEDDING_MODEL', { infer: true }),
      answered: recorder.totals(),
      thresholds,
      evaluations,
    });
    console.log(`\n${formatReport(report)}`);

    const jsonPath = resolve(process.cwd(), args.jsonPath);
    try {
      mkdirSync(dirname(jsonPath), { recursive: true });
      writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
      console.log(`\nJSON report: ${args.jsonPath}`);
    } catch {
      console.error(`\nCould not write the JSON report to ${args.jsonPath}`);
      return 2;
    }
    return report.exitCode;
  } finally {
    try {
      if (createdJobs.length > 0) {
        // Matches go with their job (ON DELETE CASCADE).
        await app
          .get(DataSource)
          .query('DELETE FROM jobs WHERE id = ANY($1)', [createdJobs]);
      }
    } catch {
      console.error('Could not delete the jobs created by this run.');
    }
    await app.close();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  if (error instanceof EvalConfigError) {
    console.error(error.message);
  } else if (
    error instanceof Error &&
    error.message.startsWith('Invalid environment configuration')
  ) {
    // Names the missing or invalid keys, never their values.
    console.error(error.message);
  } else {
    const name = error instanceof Error ? error.name : 'unknown error';
    console.error(
      `eval could not run (${name}). Is the database running and migrated (docker compose up -d --wait, npm run migration:run)?`,
    );
  }
  process.exitCode = 2;
}
