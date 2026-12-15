import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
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

/**
 * Gemini embedding task types. The SDK types `taskType` as a plain string;
 * these are the values documented for gemini-embedding-001.
 */
export type EmbedTaskType =
  | 'RETRIEVAL_DOCUMENT'
  | 'RETRIEVAL_QUERY'
  | 'SEMANTIC_SIMILARITY'
  | 'CLASSIFICATION'
  | 'CLUSTERING'
  | 'QUESTION_ANSWERING'
  | 'FACT_VERIFICATION'
  | 'CODE_RETRIEVAL_QUERY';

export interface EmbedOptions {
  taskType?: EmbedTaskType;
}

/**
 * Texts per embedContent request. The installed SDK typings state no input
 * limit, so this is a deliberately conservative group size (a CV produces a
 * few dozen items), not a documented maximum.
 */
export const EMBED_BATCH_SIZE = 50;

export interface LlmModelInfo {
  name: string;
  supportedActions: string[];
}

function kindForStatus(status: number | undefined): LlmErrorKind {
  if (status === 429) return 'rate_limited';
  if (status !== undefined && status >= 500) return 'unavailable';
  if (status === 404) return 'not_found';
  if (status === 400) return 'invalid_request';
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
 * model name, kind and HTTP status: the raw SDK text (which may echo request
 * details) is dropped, so the API key cannot reach logs or API responses.
 */
function toLlmError(
  operation: string,
  model: string | undefined,
  error: unknown,
): LlmError {
  if (error instanceof LlmError) return error;
  const status = statusOf(error);
  const kind = kindForStatus(status);
  const modelPart = model === undefined ? '' : ` (model ${model})`;
  const suffix = status === undefined ? '' : ` (HTTP ${status})`;
  return new LlmError(
    kind,
    `Gemini ${operation}${modelPart} failed: ${kind}${suffix}`,
    status,
  );
}

/** Options for {@link LlmService.generateJson}; every field is optional. */
export interface GenerateJsonOptions {
  /** Total tries per model call for rate_limited / unavailable. Default 3. */
  maxAttempts?: number;
  /** Delay before the first retry in ms. Default 500. */
  baseDelayMs?: number;
  /** Multiplier applied to the delay on each further retry. Default 2. */
  factor?: number;
  /** Upper bound of a single delay in ms. Default 8000. */
  maxDelayMs?: number;
  /** Waits `ms`; injectable so tests do not really sleep. */
  sleep?: (ms: number) => Promise<void>;
  /** Random source in [0, 1) for the jitter; injectable for tests. */
  random?: () => number;
}

const RETRYABLE_KINDS: readonly LlmErrorKind[] = [
  'rate_limited',
  'unavailable',
];

/**
 * Error kinds that make generation move on to the next model once a model has
 * exhausted its retries (ADR-026). Everything else (invalid input, auth,
 * empty or invalid output) would fail the same way on any model.
 */
const FALLBACK_KINDS: readonly LlmErrorKind[] = [
  'rate_limited',
  'unavailable',
  'not_found',
];

/** A generated value together with the model that produced it. */
export interface WithModel<T> {
  value: T;
  /** The model that answered (the primary one or a fallback). */
  model: string;
}

const DEFAULT_SLEEP = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * JSON Schema keywords removed from the schema sent to Gemini. Some are not
 * accepted (`$schema`, `minLength`, `maxLength`, `pattern`, `const`, ...);
 * numeric bounds and array length limits are accepted but make the schema too
 * complex to serve (HTTP 400 "too many states", seen with `minYears` bounds
 * inside an array of up to 80 items). Gemini does not enforce them reliably
 * anyway: Zod still validates every constraint on the answer (ADR-016).
 */
const UNSUPPORTED_SCHEMA_KEYWORDS = new Set([
  '$schema',
  'minLength',
  'maxLength',
  'pattern',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'uniqueItems',
  'minimum',
  'maximum',
  'minItems',
  'maxItems',
  'const',
  'default',
]);

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (typeof node !== 'object' || node === null) return node;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (!UNSUPPORTED_SCHEMA_KEYWORDS.has(key)) {
      result[key] = stripUnsupported(value);
    }
  }
  return result;
}

/** Zod schema -> JSON Schema restricted to what Gemini accepts. */
export function toGeminiJsonSchema(schema: z.ZodType): unknown {
  return stripUnsupported(z.toJSONSchema(schema));
}

/** Compact, value-free description of Zod issues ("path: message"). */
function describeIssues(issues: readonly z.core.$ZodIssue[]): string[] {
  return issues.map(
    (issue) =>
      `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`,
  );
}

const MAX_PREVIOUS_OUTPUT_CHARS = 4000;

function repairPrompt(
  prompt: string,
  previousOutput: string,
  problems: string[],
): string {
  return [
    prompt,
    '',
    'Your previous answer was rejected. Problems found:',
    ...problems.map((problem) => `- ${problem}`),
    '',
    'Previous answer (for reference):',
    previousOutput.slice(0, MAX_PREVIOUS_OUTPUT_CHARS),
    '',
    'Answer again with a single JSON value that fixes every problem and matches the required schema exactly. Do not add any text outside the JSON.',
  ].join('\n');
}

type JsonParse<T> =
  { ok: true; value: T } | { ok: false; problems: string[]; reason: string };

function parseJson<T>(text: string, schema: z.ZodType<T>): JsonParse<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      reason: 'not valid JSON',
      problems: ['The answer is not valid JSON.'],
    };
  }
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  const problems = describeIssues(result.error.issues);
  const paths = [
    ...new Set(
      result.error.issues.map((i) => i.path.map(String).join('.') || '(root)'),
    ),
  ];
  return {
    ok: false,
    reason: `schema mismatch at ${paths.join(', ')}`,
    problems,
  };
}

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  constructor(
    @Inject(GEMINI_CLIENT) private readonly client: GeminiClient,
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
  ) {}

  async generateText(prompt: string): Promise<string> {
    return (await this.generateTextWithModel(prompt)).text;
  }

  /**
   * Like {@link generateText}, also reporting which model answered: the
   * primary GEMINI_MODEL or one of GEMINI_FALLBACK_MODELS.
   */
  async generateTextWithModel(
    prompt: string,
  ): Promise<{ text: string; model: string }> {
    const result = await this.generateWithFallback((model) =>
      this.generate(model, prompt),
    );
    return { text: result.value, model: result.model };
  }

  /**
   * Asks Gemini for JSON matching `schema` and returns it parsed and
   * validated. Transient failures (rate_limited, unavailable) are retried with
   * exponential backoff and jitter; invalid JSON or a schema mismatch gets one
   * repair attempt, then throws LlmError('invalid_output') (ADR-016). When
   * fallback models are configured and a model keeps failing with
   * rate_limited, unavailable or not_found, the next model is tried (ADR-026).
   */
  async generateJson<T>(
    prompt: string,
    schema: z.ZodType<T>,
    options: GenerateJsonOptions = {},
  ): Promise<T> {
    return (await this.generateJsonWithModel(prompt, schema, options)).value;
  }

  /**
   * Like {@link generateJson}, also reporting which model produced the
   * accepted answer. The repair attempt stays on the model that answered the
   * first time.
   */
  async generateJsonWithModel<T>(
    prompt: string,
    schema: z.ZodType<T>,
    options: GenerateJsonOptions = {},
  ): Promise<WithModel<T>> {
    const config = {
      responseMimeType: 'application/json',
      responseJsonSchema: toGeminiJsonSchema(schema),
    };
    const first = await this.generateWithFallback((model) =>
      this.generateWithRetry(model, prompt, config, options),
    );
    const firstParse = parseJson(first.value, schema);
    if (firstParse.ok) return { value: firstParse.value, model: first.model };

    this.logger.warn(
      `Model output invalid (${firstParse.reason}); making one repair attempt`,
    );
    const second = await this.generateWithRetry(
      first.model,
      repairPrompt(prompt, first.value, firstParse.problems),
      config,
      options,
    );
    const secondParse = parseJson(second, schema);
    if (secondParse.ok) {
      return { value: secondParse.value, model: first.model };
    }

    throw new LlmError(
      'invalid_output',
      `Gemini generateContent (model ${first.model}) returned invalid output after a repair attempt: ${secondParse.reason}`,
    );
  }

  /** The primary model followed by the configured fallbacks, without repeats. */
  private generationModels(): string[] {
    const primary = this.config.get('GEMINI_MODEL', { infer: true });
    const fallbacks =
      this.config.get('GEMINI_FALLBACK_MODELS', { infer: true }) ?? [];
    return [
      ...new Set([
        primary,
        ...fallbacks.filter((model) => model.trim() !== ''),
      ]),
    ];
  }

  /**
   * Runs `attempt` against each model in order. It moves to the next model
   * only when the current one failed with a fallback kind; any other error, or
   * the last model's error, is thrown as is.
   */
  private async generateWithFallback<T>(
    attempt: (model: string) => Promise<T>,
  ): Promise<WithModel<T>> {
    const models = this.generationModels();
    for (let index = 0; ; index++) {
      const model = models[index]!;
      try {
        return { value: await attempt(model), model };
      } catch (error) {
        const next = models[index + 1];
        if (
          next === undefined ||
          !(error instanceof LlmError) ||
          !FALLBACK_KINDS.includes(error.kind)
        ) {
          throw error;
        }
        this.logger.warn(
          `Falling back from model ${model} to model ${next} after ${error.kind}`,
        );
      }
    }
  }

  private async generate(
    model: string,
    prompt: string,
    config?: Record<string, unknown>,
  ): Promise<string> {
    let text: string | undefined;
    try {
      const response = await this.client.models.generateContent({
        model,
        contents: prompt,
        ...(config === undefined ? {} : { config }),
      });
      text = response.text;
    } catch (error) {
      throw toLlmError('generateContent', model, error);
    }
    if (text === undefined || text.trim() === '') {
      throw new LlmError('empty_response', 'Gemini returned an empty response');
    }
    return text;
  }

  private async generateWithRetry(
    model: string,
    prompt: string,
    config: Record<string, unknown>,
    options: GenerateJsonOptions,
  ): Promise<string> {
    const maxAttempts = options.maxAttempts ?? 3;
    const baseDelayMs = options.baseDelayMs ?? 500;
    const factor = options.factor ?? 2;
    const maxDelayMs = options.maxDelayMs ?? 8000;
    const sleep = options.sleep ?? DEFAULT_SLEEP;
    const random = options.random ?? Math.random;

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.generate(model, prompt, config);
      } catch (error) {
        if (
          !(error instanceof LlmError) ||
          !RETRYABLE_KINDS.includes(error.kind) ||
          attempt >= maxAttempts
        ) {
          throw error;
        }
        const ceiling = Math.min(
          maxDelayMs,
          baseDelayMs * factor ** (attempt - 1),
        );
        // Equal jitter: between half and the full ceiling.
        const delay = Math.round(ceiling / 2 + (random() * ceiling) / 2);
        this.logger.warn(
          `Retrying Gemini call after ${error.kind}: attempt ${attempt}/${maxAttempts} failed, waiting ${delay} ms`,
        );
        await sleep(delay);
      }
    }
  }

  /**
   * Embeds `texts` and returns one vector per text, in order. Inputs go out in
   * groups of {@link EMBED_BATCH_SIZE}. `taskType` tells Gemini what the
   * vectors are for: RETRIEVAL_DOCUMENT for stored evidence, RETRIEVAL_QUERY
   * for search queries. Callers must redact personal data first (ADR-020).
   */
  async embed(
    texts: string[],
    options: EmbedOptions = {},
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      vectors.push(
        ...(await this.embedBatch(
          texts.slice(i, i + EMBED_BATCH_SIZE),
          options,
        )),
      );
    }
    return vectors;
  }

  private async embedBatch(
    texts: string[],
    options: EmbedOptions,
  ): Promise<number[][]> {
    const model = this.config.get('GEMINI_EMBEDDING_MODEL', { infer: true });
    let embeddings;
    try {
      const response = await this.client.models.embedContent({
        model,
        contents: texts,
        ...(options.taskType === undefined
          ? {}
          : { config: { taskType: options.taskType } }),
      });
      embeddings = response.embeddings;
    } catch (error) {
      throw toLlmError('embedContent', model, error);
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
      throw toLlmError('listModels', undefined, error);
    }
    return result;
  }
}
