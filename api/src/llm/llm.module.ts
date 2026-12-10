import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import type { Env } from '../config/env.schema.js';
import { GEMINI_CLIENT } from './llm.constants.js';
import { LlmService } from './llm.service.js';

@Module({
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
