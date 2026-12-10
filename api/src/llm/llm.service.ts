import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { GoogleGenAI } from '@google/genai';
import type { Env } from '../config/env.schema.js';
import { GEMINI_CLIENT } from './llm.constants.js';
import { LlmError, type LlmErrorKind } from './llm.error.js';

/** The slice of the Gemini SDK this service uses (easy to fake in tests). */
export type GeminiClient = {
  models: Pick<
    GoogleGenAI['models'],
    'generateContent' | 'embedContent' | 'list'
  >;
};

export interface LlmModelInfo {
  name: string;
  supportedActions: string[];
}

function kindForStatus(status: number | undefined): LlmErrorKind {
  if (status === 429) return 'rate_limited';
  if (status !== undefined && status >= 500) return 'unavailable';
  if (status === 400 || status === 404) return 'invalid_request';
  return 'unknown';
}

function statusOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const { status } = error as { status: unknown };
    if (typeof status === 'number') return status;
  }
  return undefined;
}

/**
 * Maps any SDK failure to an LlmError. The message uses only the operation,
 * kind and HTTP status: the raw SDK text (which may echo request details) is
 * dropped, so the API key cannot reach logs or API responses.
 */
function toLlmError(operation: string, error: unknown): LlmError {
  if (error instanceof LlmError) return error;
  const status = statusOf(error);
  const kind = kindForStatus(status);
  const suffix = status === undefined ? '' : ` (HTTP ${status})`;
  return new LlmError(
    kind,
    `Gemini ${operation} failed: ${kind}${suffix}`,
    status,
  );
}

@Injectable()
export class LlmService {
  constructor(
    @Inject(GEMINI_CLIENT) private readonly client: GeminiClient,
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
  ) {}

  async generateText(prompt: string): Promise<string> {
    let text: string | undefined;
    try {
      const response = await this.client.models.generateContent({
        model: this.config.get('GEMINI_MODEL', { infer: true }),
        contents: prompt,
      });
      text = response.text;
    } catch (error) {
      throw toLlmError('generateContent', error);
    }
    if (text === undefined || text.trim() === '') {
      throw new LlmError('empty_response', 'Gemini returned an empty response');
    }
    return text;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    let embeddings;
    try {
      const response = await this.client.models.embedContent({
        model: this.config.get('GEMINI_EMBEDDING_MODEL', { infer: true }),
        contents: texts,
      });
      embeddings = response.embeddings;
    } catch (error) {
      throw toLlmError('embedContent', error);
    }
    const vectors = (embeddings ?? []).map((e) => e.values ?? []);
    if (
      vectors.length !== texts.length ||
      vectors.some((v) => v.length === 0)
    ) {
      throw new LlmError(
        'empty_response',
        'Gemini returned missing or incomplete embeddings',
      );
    }
    return vectors;
  }

  /** Lists the models visible to the configured key (names and actions only). */
  async listModels(): Promise<LlmModelInfo[]> {
    const result: LlmModelInfo[] = [];
    try {
      const pager = await this.client.models.list();
      for await (const model of pager) {
        if (model.name) {
          result.push({
            name: model.name,
            supportedActions: model.supportedActions ?? [],
          });
        }
      }
    } catch (error) {
      throw toLlmError('listModels', error);
    }
    return result;
  }
}
