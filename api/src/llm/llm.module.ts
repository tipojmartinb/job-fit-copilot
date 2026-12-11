import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import type { Env } from '../config/env.schema.js';
import { GEMINI_CLIENT } from './llm.constants.js';
import { LlmController } from './llm.controller.js';
import { LlmService } from './llm.service.js';

@Module({
  // The controller brings its own guard and filter (see LlmController).
  controllers: [LlmController],
  providers: [
    {
      provide: GEMINI_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new GoogleGenAI({
          apiKey: config.get('GEMINI_API_KEY', { infer: true }),
        }),
    },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
