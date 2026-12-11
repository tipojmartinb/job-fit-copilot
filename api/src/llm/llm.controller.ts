import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  StandardSchemaValidationPipe,
  UseFilters,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Env } from '../config/env.schema.js';
import { LlmErrorFilter } from './llm-error.filter.js';
import { LlmService } from './llm.service.js';
import { PlaygroundGuard } from './playground.guard.js';

const PREVIEW_LENGTH = 5;
const PLAYGROUND_ACTIONS = ['generateContent', 'embedContent'];

export const generateBodySchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
});
export type GenerateBody = z.infer<typeof generateBodySchema>;

export const embedBodySchema = z.object({
  texts: z.array(z.string().trim().min(1).max(2000)).min(1).max(8),
});
export type EmbedBody = z.infer<typeof embedBodySchema>;

/**
 * Dev-only playground to try Gemini from Postman/curl (ADR-015). Hidden in
 * production unless LLM_PLAYGROUND_ENABLED=true; never returns full vectors.
 */
@Controller('llm')
@UseGuards(PlaygroundGuard)
@UseFilters(LlmErrorFilter)
@UsePipes(new StandardSchemaValidationPipe())
export class LlmController {
  constructor(
    @Inject(LlmService) private readonly llm: LlmService,
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
  ) {}

  @Post('generate')
  @HttpCode(200)
  async generate(@Body({ schema: generateBodySchema }) body: GenerateBody) {
    const started = performance.now();
    const text = await this.llm.generateText(body.prompt);
    return {
      model: this.config.get('GEMINI_MODEL', { infer: true }),
      text,
      elapsedMs: Math.round(performance.now() - started),
    };
  }

  @Post('embed')
  @HttpCode(200)
  async embed(@Body({ schema: embedBodySchema }) body: EmbedBody) {
    const vectors = await this.llm.embed(body.texts);
    const first = vectors[0] ?? [];
    return {
      model: this.config.get('GEMINI_EMBEDDING_MODEL', { infer: true }),
      count: vectors.length,
      dimension: first.length,
      preview: first.slice(0, PREVIEW_LENGTH),
    };
  }

  @Get('models')
  async models() {
    const models = (await this.llm.listModels()).filter((model) =>
      model.supportedActions.some((action) =>
        PLAYGROUND_ACTIONS.includes(action),
      ),
    );
    return { count: models.length, models };
  }
}
