import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { validateEnv, type Env } from '../config/env.schema.js';
import { LlmModule } from '../llm/llm.module.js';
import { LlmError } from '../llm/llm.error.js';
import { LlmService, type LlmModelInfo } from '../llm/llm.service.js';

// Set SMOKE_LIST_LIMIT to print more model names than the default 10.
const LIST_LIMIT = Number(process.env.SMOKE_LIST_LIMIT ?? 10);

// Same ConfigModule setup as AppModule (loads and validates the user's config)
// but without the database, so the smoke test needs no running Postgres.
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    LlmModule,
  ],
})
class SmokeModule {}

function bareName(name: string): string {
  return name.replace(/^models\//, '');
}

function printModels(
  title: string,
  models: LlmModelInfo[],
  action: string,
  configured: string,
): void {
  const matching = models
    .filter((m) => m.supportedActions.includes(action))
    .map((m) => bareName(m.name));
  console.log(`\n${title} (${matching.length} models, names only):`);
  const shown = matching.slice(0, LIST_LIMIT);
  if (matching.includes(configured) && !shown.includes(configured)) {
    shown.push(configured);
  }
  for (const name of shown) {
    console.log(`  ${name === configured ? '*' : ' '} ${name}`);
  }
  if (matching.length > shown.length) {
    console.log(`  ... and ${matching.length - shown.length} more`);
  }
  console.log(
    matching.includes(configured)
      ? `  configured "${configured}": available`
      : `  configured "${configured}": NOT in the listing for ${action}`,
  );
}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(SmokeModule, {
    logger: ['error', 'warn'],
  });
  try {
    const llm = app.get(LlmService);
    const config = app.get<ConfigService<Env, true>>(ConfigService);
    const genModel = config.get('GEMINI_MODEL', { infer: true });
    const embedModel = config.get('GEMINI_EMBEDDING_MODEL', { infer: true });

    const models = await llm.listModels();
    printModels('generateContent', models, 'generateContent', genModel);
    printModels('embedContent', models, 'embedContent', embedModel);

    const text = await llm.generateText('Reply with exactly one word: pong');
    console.log(`\ngenerateText (${genModel}): ${JSON.stringify(text.trim())}`);

    const vectors = await llm.embed(['software engineer', 'backend developer']);
    const dimensions = vectors.map((v) => v.length);
    console.log(
      `embed (${embedModel}): ${vectors.length} vectors, dimension ${dimensions.join(', ')}`,
    );
    if (new Set(dimensions).size !== 1) {
      throw new Error('Embedding dimensions differ between inputs');
    }
    console.log('\nSmoke test passed.');
  } finally {
    await app.close();
  }
}

try {
  await main();
} catch (error) {
  // LlmError messages never contain the API key; other errors show the
  // message only (no stack, no cause).
  const detail =
    error instanceof LlmError
      ? `${error.kind}: ${error.message}`
      : error instanceof Error
        ? error.message
        : 'unknown error';
  console.error(`\nSmoke test FAILED — ${detail}`);
  process.exitCode = 1;
}
